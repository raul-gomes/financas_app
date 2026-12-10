"""Investment valuation engine: pure functions over assets, movements, cash and market data."""

from datetime import date
from decimal import Decimal

import pytest

from app.services.investment_valuation import (
    AssetData,
    CashData,
    MarketData,
    MovementData,
    cash_balance,
    closed_at,
    external_money,
    income_tax,
    maturity_redemption,
    position,
    realized,
    value_at,
)

D = Decimal


def mov(
    kind: str,
    day: date,
    amount: str,
    *,
    quantity: str | None = None,
    price: str | None = None,
    source: str | None = None,
    automatic: bool = False,
    closes: bool = False,
    movement_id: int = 1,
) -> MovementData:
    return MovementData(
        id=movement_id,
        kind=kind,
        date=day,
        amount=D(amount),
        quantity=D(quantity) if quantity else None,
        unit_price=D(price) if price else None,
        source=source if kind == "contribution" else None,
        automatic=automatic,
        closes=closes,
    )


def asset(kind: str, movements: list[MovementData], **fields) -> AssetData:
    defaults = {
        "id": 1,
        "name": "Ativo",
        "ticker": None,
        "bank_code": "260",
        "indexer": None,
        "rate": None,
        "maturity_date": None,
    }
    defaults.update(fields)
    return AssetData(kind=kind, movements=tuple(movements), **defaults)


# Two business days of CDI at 0.05% a day.
CDI = [(date(2026, 1, 2), D("0.05")), (date(2026, 1, 5), D("0.05"))]


def test_cdi_factor_compounds_each_business_day_at_the_contracted_share():
    market = MarketData(quotes={}, cdi=CDI, ipca={})
    assert market.cdi_factor(date(2026, 1, 1), date(2026, 1, 5), D("100")) == D("1.0005") ** 2
    assert market.cdi_factor(date(2026, 1, 1), date(2026, 1, 5), D("110")) == D("1.00055") ** 2
    # The start day itself does not earn: money applied on 2 Jan only earns on 5 Jan.
    assert market.cdi_factor(date(2026, 1, 2), date(2026, 1, 5), D("100")) == D("1.0005")


def test_cdb_grows_by_cdi_and_a_partial_redemption_leaves_the_rest():
    market = MarketData(quotes={}, cdi=CDI, ipca={})
    cdb = asset(
        "cdb",
        [mov("contribution", date(2026, 1, 1), "1000", source="external")],
        indexer="cdi",
        rate=D("100"),
    )
    value = value_at(cdb, date(2026, 1, 5), market)
    assert value.invested == D("1000.00")
    assert value.gross == D("1001.00")  # 1000 x 1.0005^2, rounded to cents

    redeemed = asset(
        "cdb",
        [
            mov("contribution", date(2026, 1, 1), "1000", source="external"),
            mov("redemption", date(2026, 1, 2), "500.50", movement_id=2),
        ],
        indexer="cdi",
        rate=D("100"),
    )
    # 1000 earns until 2 Jan (1000.50), 500.50 leaves, the remaining 500.00 earns one more day.
    assert value_at(redeemed, date(2026, 1, 5), market).gross == D("500.25")


def test_prefixed_uses_business_days_over_252():
    market = MarketData(quotes={}, cdi=CDI, ipca={})
    pre = asset(
        "cdb", [mov("contribution", date(2026, 1, 1), "1000")], indexer="prefixed", rate=D("12")
    )
    expected = (D("1000") * D("1.12") ** (D(2) / D(252))).quantize(D("0.01"))
    assert value_at(pre, date(2026, 1, 5), market).gross == expected


def test_ipca_is_pro_rata_inside_the_month_plus_the_real_rate():
    market = MarketData(quotes={}, cdi=CDI, ipca={"2026-01": D("0.31")})
    # Half of January (15 of 31 days) of IPCA, and no real rate.
    factor = market.ipca_factor(date(2026, 1, 1), date(2026, 1, 16))
    assert factor == D("1.0031") ** (D(15) / D(31))
    lca = asset("lca", [mov("contribution", date(2026, 1, 1), "1000")], indexer="ipca", rate=D("0"))
    assert value_at(lca, date(2026, 1, 16), market).gross == (D("1000") * factor).quantize(
        D("0.01")
    )


def test_market_asset_uses_units_average_cost_and_the_last_quote_up_to_the_day():
    market = MarketData(
        quotes={"PETR4": [(date(2026, 3, 1), D("36")), (date(2026, 3, 3), D("38"))]},
        cdi=[],
        ipca={},
    )
    stock = asset(
        "stock",
        [
            mov("contribution", date(2026, 3, 1), "3600", quantity="100", price="36"),
            mov(
                "contribution", date(2026, 3, 2), "3700", quantity="100", price="37", movement_id=2
            ),
            mov("redemption", date(2026, 3, 3), "1900", quantity="50", price="38", movement_id=3),
        ],
        ticker="PETR4",
    )
    assert position(stock.movements) == (D("150"), D("36.5"))
    value = value_at(stock, date(2026, 3, 4), market)
    assert value.invested == D("5475.00")
    assert value.gross == D("5700.00")
    assert value.price == D("38")
    assert value.quote_date == date(2026, 3, 3)


def test_income_tax_follows_the_regressive_table_and_exemptions():
    contribution = [mov("contribution", date(2026, 1, 1), "1000")]
    cdb = asset("cdb", contribution)
    assert income_tax(cdb, D("100"), date(2026, 6, 1)) == D("22.50")  # 151 days
    assert income_tax(cdb, D("100"), date(2026, 12, 1)) == D("20.00")  # 334 days
    assert income_tax(cdb, D("100"), date(2027, 6, 1)) == D("17.50")  # 516 days
    assert income_tax(cdb, D("100"), date(2029, 1, 1)) == D("15.00")
    assert income_tax(asset("lci", contribution), D("100"), date(2026, 6, 1)) == D("0")
    assert income_tax(asset("stock", contribution), D("100"), date(2026, 6, 1)) == D("0")
    assert income_tax(cdb, D("-5"), date(2026, 6, 1)) == D("0")


def test_maturity_redemption_is_the_net_value_on_the_maturity_date():
    market = MarketData(quotes={}, cdi=CDI, ipca={})
    cdb = asset(
        "cdb",
        [mov("contribution", date(2026, 1, 1), "1000")],
        indexer="cdi",
        rate=D("100"),
        maturity_date=date(2026, 1, 5),
    )
    settled = maturity_redemption(cdb, market, as_of=date(2026, 1, 10))
    assert settled is not None
    assert settled.date == date(2026, 1, 5)
    assert settled.amount == D("1000.77")  # gross 1001.00 - 22.5% of the 1.00 gain (0.23, half up)
    assert maturity_redemption(cdb, market, as_of=date(2026, 1, 4)) is None

    already = asset(
        "cdb",
        [
            mov("contribution", date(2026, 1, 1), "1000"),
            mov(
                "redemption",
                date(2026, 1, 5),
                "1000.78",
                automatic=True,
                closes=True,
                movement_id=2,
            ),
        ],
        indexer="cdi",
        rate=D("100"),
        maturity_date=date(2026, 1, 5),
    )
    assert maturity_redemption(already, market, as_of=date(2026, 1, 10)) is None


def test_maturity_waits_until_the_market_data_covers_the_whole_period():
    """A backdated asset registered before the job fetched its indexes is not settled at cost."""
    cdb = asset(
        "cdb",
        [mov("contribution", date(2025, 6, 2), "1000")],
        indexer="cdi",
        rate=D("100"),
        maturity_date=date(2026, 1, 5),
    )
    only_january = MarketData(quotes={}, cdi=CDI, ipca={})
    assert maturity_redemption(cdb, only_january, as_of=date(2026, 1, 10)) is None
    no_cdi = MarketData(quotes={}, cdi=[], ipca={})
    assert maturity_redemption(cdb, no_cdi, as_of=date(2026, 1, 10)) is None
    stale = MarketData(quotes={}, cdi=[(date(2025, 6, 2), D("0.05"))], ipca={})
    assert maturity_redemption(cdb, stale, as_of=date(2026, 1, 10)) is None

    ipca_cdb = asset(
        "cdb",
        [mov("contribution", date(2026, 1, 10), "1000")],
        indexer="ipca",
        rate=D("6"),
        maturity_date=date(2026, 4, 10),
    )
    some_months = MarketData(quotes={}, cdi=[], ipca={"2026-01": D("0.4"), "2026-02": D("0.3")})
    assert maturity_redemption(ipca_cdb, some_months, as_of=date(2026, 4, 20)) is None
    up_to_march = MarketData(
        quotes={}, cdi=[], ipca={"2026-01": D("0.4"), "2026-02": D("0.3"), "2026-03": D("0.2")}
    )
    assert maturity_redemption(ipca_cdb, up_to_march, as_of=date(2026, 4, 20)) is not None

    prefixed = asset(
        "cdb",
        [mov("contribution", date(2025, 6, 2), "1000")],
        indexer="prefixed",
        rate=D("12"),
        maturity_date=date(2026, 1, 5),
    )
    assert maturity_redemption(prefixed, no_cdi, as_of=date(2026, 1, 10)) is not None

    tesouro = asset(
        "tesouro",
        [mov("contribution", date(2025, 5, 15), "4000", quantity="1", price="4000")],
        ticker="IPCA2026",
        maturity_date=date(2026, 5, 15),
    )
    old_quote = MarketData(quotes={"IPCA2026": [(date(2025, 5, 15), D("4000"))]}, cdi=[], ipca={})
    assert maturity_redemption(tesouro, old_quote, as_of=date(2026, 5, 20)) is None


def test_tesouro_maturity_sells_every_unit_at_the_last_price():
    market = MarketData(quotes={"IPCA2026": [(date(2026, 5, 15), D("4500"))]}, cdi=[], ipca={})
    tesouro = asset(
        "tesouro",
        [mov("contribution", date(2025, 5, 15), "4000", quantity="1", price="4000")],
        ticker="IPCA2026",
        maturity_date=date(2026, 5, 15),
    )
    settled = maturity_redemption(tesouro, market, as_of=date(2026, 5, 20))
    assert settled is not None
    assert settled.amount == D("4412.50")  # 4500 - 17.5% of 500 (365 days)


def test_an_asset_closes_at_maturity_on_redeem_all_or_when_every_unit_is_sold():
    matured = asset(
        "cdb",
        [
            mov("contribution", date(2026, 1, 1), "1000"),
            mov("redemption", date(2026, 3, 1), "1010", automatic=True, closes=True, movement_id=2),
        ],
    )
    assert closed_at(matured) == date(2026, 3, 1)
    sold = asset(
        "fii",
        [
            mov("contribution", date(2026, 1, 1), "1600", quantity="10", price="160"),
            mov("redemption", date(2026, 2, 1), "1700", quantity="10", price="170", movement_id=2),
        ],
    )
    assert closed_at(sold) == date(2026, 2, 1)
    assert closed_at(asset("cdb", [mov("contribution", date(2026, 1, 1), "1000")])) is None

    market = MarketData(quotes={}, cdi=[], ipca={})
    assert value_at(sold, date(2026, 3, 1), market).gross == D("0")
    result = realized(sold, market)
    assert (result.contributed, result.returned, result.gain) == (D("1600"), D("1700"), D("100"))
    assert result.days_held == 31


def test_cash_takes_redemptions_pays_contributions_from_cash_and_moves_by_itself():
    assets = [
        asset(
            "cdb",
            [
                mov("contribution", date(2026, 1, 1), "1000", source="external"),
                mov(
                    "redemption",
                    date(2026, 2, 1),
                    "1050",
                    automatic=True,
                    closes=True,
                    movement_id=2,
                ),
            ],
            bank_code="077",
        ),
        asset(
            "lci",
            [mov("contribution", date(2026, 2, 10), "300", source="cash", movement_id=3)],
            bank_code="077",
            id=2,
        ),
    ]
    cash = [
        CashData(id=1, kind="deposit", bank_code="077", date=date(2026, 2, 15), delta=D("200")),
        CashData(id=2, kind="withdrawal", bank_code="077", date=date(2026, 2, 20), delta=D("-100")),
        CashData(
            id=3, kind="adjustment", bank_code="077", date=date(2026, 2, 21), delta=D("-0.50")
        ),
    ]
    assert cash_balance("077", date(2026, 2, 5), assets, cash) == D("1050")
    assert cash_balance("077", date(2026, 3, 1), assets, cash) == D("849.50")
    assert cash_balance("260", date(2026, 3, 1), assets, cash) == D("0")
    # New money: the external contribution + deposit - withdrawal; the adjustment is not new money.
    assert external_money("077", date(2026, 3, 1), assets, cash) == D("1100")


@pytest.mark.parametrize("missing", ["cdi", "quote"])
def test_without_market_data_the_value_stays_at_cost(missing):
    market = MarketData(quotes={}, cdi=[], ipca={})
    if missing == "cdi":
        item = asset(
            "cdb", [mov("contribution", date(2026, 1, 1), "1000")], indexer="cdi", rate=D("100")
        )
        assert value_at(item, date(2026, 6, 1), market).gross == D("1000.00")
    else:
        item = asset(
            "stock",
            [mov("contribution", date(2026, 1, 1), "1000", quantity="10", price="100")],
            ticker="X",
        )
        value = value_at(item, date(2026, 6, 1), market)
        assert value.gross == D("1000.00")
        assert value.quote_date is None
