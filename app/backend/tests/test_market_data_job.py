"""Market data job: fills indexes, Tesouro and B3 prices from fake sources and settles maturities."""

from datetime import date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.errors import UpstreamError
from app.db.models.investment import (
    IndexRateORM,
    InvestmentMovementORM,
    MarketAssetORM,
    MarketQuoteORM,
)
from app.schemas.investments import AssetCreate
from app.services.brapi_client import BrapiCatalogItem, BrapiQuote
from app.services.investment_service import InvestmentService
from app.services.market_data_job import (
    TIMEZONE,
    MarketDataUpdater,
    MarketSources,
    b3_session_day,
    previous_weekday,
    seconds_until_next_run,
)
from app.services.market_sources import CDI_SERIES, IPCA_SERIES, TesouroPrice

NOW = datetime(2026, 12, 10, 0, 5, tzinfo=TIMEZONE)  # Thursday, right after midnight
TODAY = NOW.date()


class FakeBcb:
    def __init__(self, fail: bool = False):
        self.calls: list[tuple[int, date, date]] = []
        self.fail = fail

    async def series(self, code, start, end):
        if self.fail:
            raise UpstreamError("BCB fora do ar")
        self.calls.append((code, start, end))
        if code == CDI_SERIES:
            return [(start, Decimal("0.05")), (end, Decimal("0.05"))]
        return [(start.replace(day=1), Decimal("0.4"))]


class FakeTesouro:
    def __init__(self, prices=None):
        self.calls = 0
        self.rows = prices or []

    async def prices(self):
        self.calls += 1
        return self.rows


class FakeCatalog:
    def __init__(self, items=None):
        self.calls = 0
        self.items = items or []

    async def catalog(self):
        self.calls += 1
        return self.items


class FakeQuotes:
    def __init__(self):
        self.asked: list[list[str]] = []

    async def quotes(self, symbols):
        self.asked.append(symbols)
        return [BrapiQuote(s, s, False, Decimal("12.34"), date(2026, 12, 9), None) for s in symbols]


def tesouro_price(day: date, price: str, symbol: str = "IPCA2035") -> TesouroPrice:
    return TesouroPrice(symbol, "Tesouro IPCA+ 2035", date(2035, 5, 15), day, Decimal(price))


def sources(**overrides) -> MarketSources:
    base = {"bcb": FakeBcb(), "tesouro": FakeTesouro(), "catalog": FakeCatalog(), "quotes": None}
    base.update(overrides)
    return MarketSources(**base)


async def add_asset(make_uow, data: dict, user_id: int = 1) -> None:
    uow, user = await make_uow(user_id)
    await InvestmentService(uow, user, today=TODAY).create_asset(AssetCreate.model_validate(data))
    await uow.commit()


def cdb(day: str, maturity: str = "2028-01-02") -> dict:
    return {
        "kind": "cdb",
        "bank_code": "260",
        "name": "CDB",
        "indexer": "cdi",
        "rate": "100",
        "maturity_date": maturity,
        "first_movement": {
            "kind": "contribution",
            "date": day,
            "amount": "1000",
            "source": "external",
        },
    }


def market(kind: str, ticker: str, day: str) -> dict:
    return {
        "kind": kind,
        "bank_code": "102",
        "name": ticker,
        "ticker": ticker,
        "first_movement": {
            "kind": "contribution",
            "date": day,
            "quantity": "10",
            "unit_price": "10",
            "source": "external",
        },
    }


async def run(async_session, srcs: MarketSources, *, force: bool = True, now: datetime = NOW):
    return await MarketDataUpdater(async_session, srcs, now, force=force).run()


async def rows(async_session, model, *filters):
    return list((await async_session.execute(select(model).where(*filters))).scalars().all())


# ----- calendar helpers ----------------------------------------------------------------------


def test_previous_weekday_skips_the_weekend():
    assert previous_weekday(date(2026, 12, 14)) == date(2026, 12, 11)  # Monday -> Friday
    assert previous_weekday(date(2026, 12, 10)) == date(2026, 12, 9)


@pytest.mark.parametrize(
    ("moment", "day"),
    [
        (datetime(2026, 12, 10, 0, 5), date(2026, 12, 9)),  # after midnight: yesterday's close
        (datetime(2026, 12, 10, 9, 59), date(2026, 12, 9)),  # before the open
        (datetime(2026, 12, 10, 15, 0), date(2026, 12, 10)),  # trading day
        (datetime(2026, 12, 12, 15, 0), date(2026, 12, 11)),  # Saturday -> Friday
    ],
)
def test_b3_session_day(moment, day):
    assert b3_session_day(moment.replace(tzinfo=TIMEZONE)) == day


def test_next_run_is_the_next_five_past_midnight():
    assert seconds_until_next_run(datetime(2026, 12, 10, 0, 0, tzinfo=TIMEZONE)) == 300
    assert seconds_until_next_run(datetime(2026, 12, 10, 0, 5, tzinfo=TIMEZONE)) == 24 * 3600


# ----- indexes -------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_without_investments_the_indexes_are_not_fetched(async_session):
    bcb = FakeBcb()
    report = await run(async_session, sources(bcb=bcb))
    assert bcb.calls == []
    assert "indices" in report.skipped


@pytest.mark.asyncio
async def test_indexes_cover_from_the_first_movement_and_then_only_the_gaps(
    make_uow, async_session
):
    await add_asset(make_uow, cdb("2026-06-15"))
    bcb = FakeBcb()

    await run(async_session, sources(bcb=bcb))
    assert bcb.calls == [
        (CDI_SERIES, date(2026, 6, 15), TODAY),
        (IPCA_SERIES, date(2026, 6, 1), TODAY),
    ]

    # A backdated asset: CDI fetches only the older days (its tail ends today); the monthly IPCA
    # also asks for months after its last one
    await add_asset(make_uow, cdb("2026-03-02"))
    bcb.calls.clear()
    await run(async_session, sources(bcb=bcb))
    assert bcb.calls == [
        (CDI_SERIES, date(2026, 3, 2), date(2026, 6, 14)),
        (IPCA_SERIES, date(2026, 3, 1), date(2026, 5, 31)),
        (IPCA_SERIES, date(2026, 6, 2), TODAY),
    ]
    stored = await rows(async_session, IndexRateORM, IndexRateORM.series == "cdi")
    assert {r.date for r in stored} == {
        date(2026, 3, 2),
        date(2026, 6, 14),
        date(2026, 6, 15),
        TODAY,
    }


# ----- Tesouro -------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_tesouro_stores_the_catalog_and_the_held_title_since_its_purchase(
    make_uow, async_session
):
    await add_asset(make_uow, market("tesouro", "IPCA2035", "2026-12-07"))
    prices = [
        tesouro_price(date(2026, 12, 4), "2280"),  # before the purchase: not stored
        tesouro_price(date(2026, 12, 7), "2285"),
        tesouro_price(date(2026, 12, 9), "2290.12"),
        tesouro_price(date(2026, 12, 8), "20435.99", symbol="SELIC2029"),  # not held, old day
        tesouro_price(date(2026, 12, 9), "20440", symbol="SELIC2029"),
    ]

    report = await run(async_session, sources(tesouro=FakeTesouro(prices)))

    quotes = await rows(async_session, MarketQuoteORM, MarketQuoteORM.source == "tesouro")
    assert sorted((q.symbol, q.date, Decimal(q.price)) for q in quotes) == [
        ("IPCA2035", date(2026, 12, 7), Decimal("2285")),
        ("IPCA2035", date(2026, 12, 9), Decimal("2290.12")),
    ]
    catalog = await rows(async_session, MarketAssetORM, MarketAssetORM.source == "tesouro")
    assert sorted((c.symbol, Decimal(c.last_price)) for c in catalog) == [
        ("IPCA2035", Decimal("2290.12")),
        ("SELIC2029", Decimal("20440")),
    ]
    assert report.tesouro_quotes == 2


@pytest.mark.asyncio
async def test_light_run_skips_the_tesouro_download_when_prices_are_current(
    make_uow, async_session
):
    await add_asset(make_uow, market("tesouro", "IPCA2035", "2026-12-09"))
    await run(
        async_session, sources(tesouro=FakeTesouro([tesouro_price(date(2026, 12, 9), "2290")]))
    )

    tesouro = FakeTesouro()
    report = await run(async_session, sources(tesouro=tesouro), force=False)

    assert tesouro.calls == 0
    assert "tesouro" in report.skipped


# ----- B3 ------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_b3_stores_the_catalog_and_the_session_close_of_held_tickers(make_uow, async_session):
    await add_asset(make_uow, market("stock", "PETR4", "2026-11-03"))
    items = [
        BrapiCatalogItem("PETR4", "PETROBRAS", "stock", Decimal("41.18")),
        BrapiCatalogItem("HGLG11", "CSHG LOG", "fii", Decimal("160.5")),
        BrapiCatalogItem("NOPRICE3", "X", "stock", None),
    ]

    report = await run(async_session, sources(catalog=FakeCatalog(items)))

    quotes = await rows(async_session, MarketQuoteORM, MarketQuoteORM.source == "brapi")
    assert [(q.symbol, q.date, Decimal(q.price)) for q in quotes] == [
        ("PETR4", date(2026, 12, 9), Decimal("41.18"))
    ]
    catalog = await rows(async_session, MarketAssetORM, MarketAssetORM.source == "brapi")
    assert sorted(c.symbol for c in catalog) == ["HGLG11", "PETR4"]
    assert report.catalog_rows == 2


@pytest.mark.asyncio
async def test_ticker_missing_from_the_list_uses_the_token_quote_when_available(
    make_uow, async_session
):
    await add_asset(make_uow, market("stock", "RARE3", "2026-11-03"))
    quotes = FakeQuotes()

    await run(async_session, sources(catalog=FakeCatalog([]), quotes=quotes))

    assert quotes.asked == [["RARE3"]]
    stored = await rows(async_session, MarketQuoteORM, MarketQuoteORM.symbol == "RARE3")
    assert [(q.date, Decimal(q.price)) for q in stored] == [(date(2026, 12, 9), Decimal("12.34"))]


@pytest.mark.asyncio
async def test_light_run_skips_the_list_when_held_tickers_have_the_session_close(
    make_uow, async_session
):
    await add_asset(make_uow, market("stock", "PETR4", "2026-11-03"))
    items = [BrapiCatalogItem("PETR4", "PETROBRAS", "stock", Decimal("41.18"))]
    await run(async_session, sources(catalog=FakeCatalog(items)))

    catalog = FakeCatalog(items)
    await run(async_session, sources(catalog=catalog), force=False)
    assert catalog.calls == 0

    # A new ticker is not current: the light run fetches the list
    await add_asset(make_uow, market("stock", "VALE3", "2026-12-01"))
    await run(async_session, sources(catalog=catalog), force=False)
    assert catalog.calls == 1


# ----- failures and maturities ---------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_failing_source_is_reported_and_the_others_still_run(make_uow, async_session):
    await add_asset(make_uow, market("stock", "PETR4", "2026-11-03"))
    items = [BrapiCatalogItem("PETR4", "PETROBRAS", "stock", Decimal("41.18"))]

    report = await run(async_session, sources(bcb=FakeBcb(fail=True), catalog=FakeCatalog(items)))

    assert report.errors == ["indices"]
    assert report.b3_quotes == 1


@pytest.mark.asyncio
async def test_the_job_settles_matured_assets_of_every_user(make_uow, async_session):
    # Created while still running (today = 2026-09-01); it matures on 2026-10-01
    async_session.add_all(
        IndexRateORM(series="cdi", date=d, value=Decimal("0.05"))
        for d in (date(2025, 10, 1), date(2026, 9, 30))
    )
    await async_session.commit()
    uow, user = await make_uow(2)
    await InvestmentService(uow, user, today=date(2026, 9, 1)).create_asset(
        AssetCreate.model_validate(cdb("2025-10-01", maturity="2026-10-01"))
    )
    await uow.commit()

    report = await run(async_session, sources())

    automatic = await rows(
        async_session, InvestmentMovementORM, InvestmentMovementORM.automatic.is_(True)
    )
    assert [(m.user_id, m.date, m.closes) for m in automatic] == [(2, date(2026, 10, 1), True)]
    assert report.settled_users == 1

    await run(async_session, sources())  # idempotent: nothing more to settle
    assert (
        len(
            await rows(
                async_session, InvestmentMovementORM, InvestmentMovementORM.automatic.is_(True)
            )
        )
        == 1
    )


# ----- write trigger -------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_a_write_during_a_triggered_run_makes_it_run_again(monkeypatch):
    import asyncio

    from app.services import market_data_job as job

    runs: list[bool] = []
    release = asyncio.Event()

    async def fake_run(*, force: bool = True, now=None):
        runs.append(force)
        if len(runs) == 1:
            await release.wait()

    monkeypatch.setattr(job.Config, "MARKET_DATA_JOB_ENABLED", True)
    monkeypatch.setattr(job, "run_market_update_once", fake_run)

    await job.trigger_market_update()
    await asyncio.sleep(0)
    await job.trigger_market_update()  # during the first run
    await job.trigger_market_update()  # collapses into the same re-run
    release.set()
    await asyncio.gather(*job._triggered)

    assert runs == [False, False]


@pytest.mark.asyncio
async def test_the_trigger_does_nothing_when_the_job_is_disabled(monkeypatch):
    from app.services import market_data_job as job

    async def fail(**kwargs):
        raise AssertionError("must not run")

    monkeypatch.setattr(job, "run_market_update_once", fail)
    await job.trigger_market_update()
    assert not job._triggered
