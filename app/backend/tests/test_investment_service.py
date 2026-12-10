"""InvestmentService: portfolio use cases over the authenticated user's data."""

from datetime import date
from decimal import Decimal

import pytest

from app.core.errors import NotFoundError, ValidationError
from app.db.models.investment import IndexRateORM, MarketAssetORM, MarketQuoteORM
from app.schemas.investments import AssetCreate, AssetUpdate, CashMovementCreate, MovementCreate
from app.services.investment_service import InvestmentService

TODAY = date(2026, 12, 9)


def cdb(amount: str = "1000", day: str = "2026-01-02", **extra) -> AssetCreate:
    data = {
        "kind": "cdb",
        "bank_code": "260",
        "name": "CDB Nubank",
        "indexer": "cdi",
        "rate": "100",
        "maturity_date": "2028-01-02",
        "first_movement": {
            "kind": "contribution",
            "date": day,
            "amount": amount,
            "source": "external",
        },
    }
    data.update(extra)
    return AssetCreate.model_validate(data)


def stock(
    quantity: str = "100", price: str = "36.50", source: str = "external", bank: str = "102"
) -> AssetCreate:
    return AssetCreate.model_validate(
        {
            "kind": "stock",
            "bank_code": bank,
            "name": "Petrobras PN",
            "ticker": "petr4",
            "first_movement": {
                "kind": "contribution",
                "date": "2026-07-01",
                "quantity": quantity,
                "unit_price": price,
                "source": source,
            },
        }
    )


async def store_cdi(async_session, *days: date, rate: str = "0") -> None:
    """CDI rows on the given days (0% keeps amounts at cost; the days make the period covered)."""
    async_session.add_all(IndexRateORM(series="cdi", date=d, value=Decimal(rate)) for d in days)
    await async_session.commit()


#: CDI covering a CDB bought on 2025-10-01 that matures on 2026-10-01 (at 0%: no gain, no tax).
MATURED_CDB_CDI = (date(2025, 10, 1), date(2026, 9, 30))


async def service_for(make_uow, user_id: int = 1) -> InvestmentService:
    uow, user = await make_uow(user_id)
    return InvestmentService(uow, user, today=TODAY)


@pytest.mark.asyncio
async def test_create_asset_normalizes_the_ticker_and_answers_the_valued_detail(
    make_uow, async_session
):
    async_session.add(
        MarketQuoteORM(
            source="brapi", symbol="PETR4", date=date(2026, 12, 8), price=Decimal("38.12")
        )
    )
    await async_session.commit()
    service = await service_for(make_uow)

    detail = await service.create_asset(stock())

    assert detail.asset.ticker == "PETR4"
    assert detail.asset.quantity == 100
    assert detail.asset.average_price == 36.5
    assert detail.asset.gross == 3812.0
    assert detail.asset.quote_date == date(2026, 12, 8)
    assert [m.kind for m in detail.movements] == ["contribution"]


@pytest.mark.asyncio
async def test_cdb_grows_with_the_stored_cdi(make_uow, async_session):
    async_session.add_all(
        [IndexRateORM(series="cdi", date=date(2026, 1, d), value=Decimal("0.05")) for d in (5, 6)]
    )
    await async_session.commit()
    service = await service_for(make_uow)
    detail = await service.create_asset(cdb())
    assert detail.asset.gross == 1001.0  # 1000 x 1.0005^2


@pytest.mark.asyncio
async def test_matured_cdb_is_settled_into_the_cash_and_closed(make_uow, async_session):
    await store_cdi(async_session, *MATURED_CDB_CDI)
    service = await service_for(make_uow)
    created = await service.create_asset(cdb(maturity_date="2026-10-01", day="2025-10-01"))

    assert created.asset.status == "closed"
    assert created.asset.closed_at == date(2026, 10, 1)
    automatic = [m for m in created.movements if m.automatic]
    assert (
        automatic and automatic[0].amount == 1000.0
    )  # CDI at 0%: value stays at cost, no gain, no tax

    overview = await service.overview(None, "all")
    assert [a.id for a in overview.closed_assets] == [created.asset.id]
    assert overview.cash.total == 1000.0
    assert overview.totals.gross == 1000.0
    assert overview.totals.invested == 1000.0


@pytest.mark.asyncio
async def test_matured_cdb_waits_for_its_cdi_and_is_settled_once_it_arrives(
    make_uow, async_session
):
    """Registered before the job fetched the CDI: not settled at cost; settled with the yield later."""
    service = await service_for(make_uow)
    created = await service.create_asset(cdb(maturity_date="2026-10-01", day="2025-10-01"))
    assert created.asset.status != "closed"
    assert not [m for m in created.movements if m.automatic]

    await store_cdi(async_session, *MATURED_CDB_CDI, rate="0.05")
    await service.settle_maturities()

    detail = await service.asset_detail(created.asset.id)
    assert detail.asset.status == "closed"
    automatic = next(m for m in detail.movements if m.automatic)
    assert automatic.amount > 1000.0


@pytest.mark.asyncio
async def test_contribution_from_cash_needs_the_balance_of_the_institution(make_uow):
    service = await service_for(make_uow)
    await service.add_cash_movement(
        CashMovementCreate(kind="deposit", bank_code="102", date=TODAY, amount="1000")
    )

    with pytest.raises(ValidationError, match="Caixa insuficiente"):
        await service.create_asset(stock(quantity="100", price="36.50", source="cash"))

    detail = await service.create_asset(stock(quantity="10", price="36.50", source="cash"))
    overview = await service.overview(None, "all")
    assert overview.cash.total == 635.0
    # The money came from the cash: no new money besides the deposit.
    assert overview.totals.invested == 1000.0
    assert detail.movements[0].source == "cash"


@pytest.mark.asyncio
async def test_redemptions_respect_units_and_value_and_redeem_all_closes(make_uow):
    service = await service_for(make_uow)
    created = await service.create_asset(stock())
    asset_id = created.asset.id

    with pytest.raises(ValidationError, match="unidades"):
        await service.add_movement(
            asset_id, MovementCreate(kind="redemption", date=TODAY, quantity="101", unit_price="38")
        )

    closed = await service.add_movement(
        asset_id,
        MovementCreate(
            kind="redemption", date=TODAY, quantity="100", unit_price="38", redeem_all=True
        ),
    )
    assert closed.asset.status == "closed"
    with pytest.raises(ValidationError, match="encerrado"):
        await service.add_movement(
            asset_id, MovementCreate(kind="contribution", date=TODAY, quantity="1", unit_price="38")
        )

    cdb_detail = await service.create_asset(cdb())
    with pytest.raises(ValidationError, match="saldo"):
        await service.add_movement(
            cdb_detail.asset.id, MovementCreate(kind="redemption", date=TODAY, amount="5000")
        )


@pytest.mark.asyncio
async def test_cash_withdrawal_and_adjustment(make_uow):
    service = await service_for(make_uow)
    await service.add_cash_movement(
        CashMovementCreate(kind="deposit", bank_code="102", date=TODAY, amount="1500")
    )
    with pytest.raises(ValidationError, match="Caixa insuficiente"):
        await service.add_cash_movement(
            CashMovementCreate(kind="withdrawal", bank_code="102", date=TODAY, amount="2000")
        )
    await service.add_cash_movement(
        CashMovementCreate(kind="withdrawal", bank_code="102", date=TODAY, amount="500")
    )
    cash = await service.add_cash_movement(
        CashMovementCreate(kind="adjustment", bank_code="102", date=TODAY, amount="1234.50")
    )
    assert cash.total == 1234.5
    overview = await service.overview(None, "all")
    assert (
        overview.totals.invested == 1000.0
    )  # deposit - withdrawal; the adjustment is not new money


@pytest.mark.asyncio
async def test_maturity_amount_can_be_edited_but_not_other_movements(make_uow, async_session):
    await store_cdi(async_session, *MATURED_CDB_CDI)
    service = await service_for(make_uow)
    created = await service.create_asset(cdb(maturity_date="2026-10-01", day="2025-10-01"))
    automatic = next(m for m in created.movements if m.automatic)
    contribution = next(m for m in created.movements if not m.automatic)

    edited = await service.update_maturity_amount(created.asset.id, automatic.id, Decimal("1050"))
    assert edited.asset.realized is not None and edited.asset.realized.returned == 1050.0
    with pytest.raises(ValidationError):
        await service.update_maturity_amount(created.asset.id, contribution.id, Decimal("1"))


@pytest.mark.asyncio
async def test_history_lists_every_line_with_totals_filters_and_pages(make_uow, async_session):
    await store_cdi(async_session, *MATURED_CDB_CDI)
    service = await service_for(make_uow)
    await service.create_asset(cdb(maturity_date="2026-10-01", day="2025-10-01"))
    await service.create_asset(stock())
    await service.add_cash_movement(
        CashMovementCreate(kind="deposit", bank_code="102", date=TODAY, amount="100")
    )

    page = await service.history(None, "all", "all", cursor=None, limit=2)
    assert page.total == 4
    assert page.has_more and page.next_cursor
    assert [item.kind for item in page.items] == ["deposit", "maturity"]
    assert page.totals.contributed == 4650.0
    rest = await service.history(None, "all", "all", cursor=page.next_cursor, limit=10)
    assert [item.kind for item in rest.items] == ["contribution", "contribution"]

    cash_only = await service.history(None, "cash", "all", cursor=None, limit=10)
    assert [item.asset_id for item in cash_only.items] == [None]
    nubank = await service.history("260", "all", "all", cursor=None, limit=10)
    assert {item.bank_code for item in nubank.items} == {"260"}


@pytest.mark.asyncio
async def test_overview_filters_by_institution_and_splits_allocation(make_uow):
    service = await service_for(make_uow)
    await service.create_asset(cdb())
    await service.create_asset(stock())

    all_banks = await service.overview(None, "6m")
    assert {i.bank_code for i in all_banks.institutions} == {"260", "102"}
    assert [row.group for row in all_banks.allocation] == ["stock", "bank"]
    assert all_banks.totals.fixed_income == 1000.0
    assert all_banks.series[-1].date == TODAY

    xp = await service.overview("102", "all")
    assert [a.ticker for a in xp.assets] == ["PETR4"]
    assert xp.totals.applied == 3650.0


@pytest.mark.asyncio
async def test_another_users_assets_are_invisible(make_uow):
    owner = await service_for(make_uow, user_id=1)
    created = await owner.create_asset(cdb())
    intruder = await service_for(make_uow, user_id=2)

    with pytest.raises(NotFoundError):
        await intruder.asset_detail(created.asset.id)
    with pytest.raises(NotFoundError):
        await intruder.update_asset(created.asset.id, AssetUpdate(bank_code="1", name="x"))
    assert (await intruder.overview(None, "all")).assets == []


@pytest.mark.asyncio
async def test_future_dates_are_refused(make_uow):
    service = await service_for(make_uow)
    with pytest.raises(ValidationError, match="futura"):
        await service.create_asset(cdb(day="2026-12-10"))


@pytest.mark.asyncio
async def test_lookup_reads_the_catalog_and_copies_the_tesouro_maturity(make_uow, async_session):
    async_session.add_all(
        [
            MarketAssetORM(
                source="brapi",
                symbol="HGLG11",
                name="CSHG Logística",
                kind="fii",
                last_price=Decimal("166.3"),
            ),
            MarketAssetORM(
                source="tesouro",
                symbol="IPCA2035",
                name="Tesouro IPCA+ 2035",
                kind="tesouro",
                maturity_date=date(2035, 5, 15),
                last_price=Decimal("2210.55"),
            ),
        ]
    )
    await async_session.commit()
    service = await service_for(make_uow)

    assert [item.ticker for item in await service.lookup("fii", "hg")] == ["HGLG11"]
    assert [item.ticker for item in await service.lookup("tesouro", "")] == ["IPCA2035"]

    created = await service.create_asset(
        AssetCreate.model_validate(
            {
                "kind": "tesouro",
                "bank_code": "102",
                "name": "Tesouro IPCA+ 2035",
                "ticker": "IPCA2035",
                "first_movement": {
                    "kind": "contribution",
                    "date": "2026-04-15",
                    "quantity": "1",
                    "unit_price": "2050",
                },
            }
        )
    )
    assert created.asset.maturity_date == date(2035, 5, 15)
