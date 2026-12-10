"""Investment valuation engine: pure functions, no database and no network.

The service maps ORM rows into the dataclasses below and the midnight job fills the market data
(docs/plano_investimentos.md). Rules:

- CDB/LCI/LCA: each contribution earns from the day after it until the valuation day; redemptions
  leave at their value of the day. ``% do CDI`` compounds the daily CDI (BCB SGS 12) times the
  contracted share; ``Prefixado`` is ``(1 + rate)^(business days / 252)``; ``IPCA +`` is the
  monthly IPCA (SGS 433) pro rata by calendar days times the real rate over business days.
  Business days are the CDI publication days; without CDI data they are estimated from calendar days.
- B3 and Tesouro: units x last quote up to the day; without a quote, the last price paid.
- Income tax (regressive table) only on fixed income gains; LCI/LCA exempt.
- An asset closes at the automatic maturity redemption, at a "redeem all" redemption, or when the
  last unit of a market asset is sold.
- Cash per institution: redemptions in, contributions paid from cash out, plus its own movements.
  New money = contributions from outside + deposits - withdrawals (adjustments are not new money).
"""

from __future__ import annotations

from bisect import bisect_right
from calendar import monthrange
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
ZERO = Decimal("0")
ONE = Decimal("1")
HUNDRED = Decimal("100")
BUSINESS_DAYS_PER_YEAR = Decimal("252")
CALENDAR_DAYS_PER_YEAR = Decimal("365")
#: Below this a position or cash counts as zero (rounding leftovers).
EPSILON = Decimal("0.005")
#: Gap allowed between the period ends and the nearest index/quote day (weekends, holidays,
#: publication delay) before a maturity is considered covered by the market data.
COVERAGE_TOLERANCE = timedelta(days=7)

MARKET_KINDS = frozenset({"tesouro", "stock", "fii", "etf", "bdr"})
INDEXED_KINDS = frozenset({"cdb", "lci", "lca"})
FIXED_INCOME_KINDS = frozenset({"cdb", "lci", "lca", "tesouro"})
TAX_EXEMPT_KINDS = frozenset({"lci", "lca"})
#: Regressive income tax on fixed income: (max days held, rate).
INCOME_TAX_TABLE: tuple[tuple[int, Decimal], ...] = (
    (180, Decimal("0.225")),
    (360, Decimal("0.20")),
    (720, Decimal("0.175")),
)
INCOME_TAX_LONG = Decimal("0.15")


def money(value: Decimal) -> Decimal:
    """Rounds to cents, half up (money convention)."""
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class MovementData:
    """One contribution or redemption of an asset."""

    id: int
    kind: str  # contribution | redemption
    date: date
    amount: Decimal
    quantity: Decimal | None
    unit_price: Decimal | None
    source: str | None  # cash | external (contributions only)
    automatic: bool  # maturity redemption posted by the midnight job
    closes: bool  # redemption that closed the asset (maturity or "redeem all")


@dataclass(frozen=True)
class AssetData:
    """One position with its movements."""

    id: int
    kind: str
    name: str
    ticker: str | None
    bank_code: str
    indexer: str | None  # cdi | ipca | prefixed
    rate: Decimal | None
    maturity_date: date | None
    movements: tuple[MovementData, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class CashData:
    """A movement of the cash itself (signed delta; an adjustment stores the difference)."""

    id: int
    kind: str  # deposit | withdrawal | adjustment
    bank_code: str
    date: date
    delta: Decimal


@dataclass(frozen=True)
class Valuation:
    """Cost and gross value of a position on a day, and the price/date used."""

    invested: Decimal
    gross: Decimal
    price: Decimal | None
    quote_date: date | None


@dataclass(frozen=True)
class Realized:
    """Result of a closed asset."""

    contributed: Decimal
    returned: Decimal
    gain: Decimal
    gain_percent: Decimal
    tax: Decimal
    days_held: int


@dataclass(frozen=True)
class SettledRedemption:
    """Redemption the midnight job posts on a maturity date (net of estimated income tax)."""

    date: date
    amount: Decimal


class MarketData:
    """Quotes and index series, indexed for lookups by day."""

    def __init__(
        self,
        quotes: dict[str, list[tuple[date, Decimal]]],
        cdi: list[tuple[date, Decimal]],
        ipca: dict[str, Decimal],
    ) -> None:
        """
        Args:
            quotes: symbol -> [(day, price)] (any order).
            cdi: [(business day, daily CDI in %)] (any order).
            ipca: "YYYY-MM" -> monthly IPCA in %.
        """
        self._quotes = {symbol: sorted(rows) for symbol, rows in quotes.items()}
        self._cdi = sorted(cdi)
        self._cdi_days = [day for day, _ in self._cdi]
        self._ipca = ipca

    def price_on(self, symbol: str | None, day: date) -> tuple[Decimal, date] | None:
        """Last quote of ``symbol`` up to ``day`` and its date, or None."""
        rows = self._quotes.get(symbol or "")
        if not rows:
            return None
        index = bisect_right(rows, (day, Decimal("Infinity")))
        if index == 0:
            return None
        quote_day, price = rows[index - 1]
        return price, quote_day

    def first_cdi_day(self) -> date | None:
        """First stored CDI day."""
        return self._cdi_days[0] if self._cdi_days else None

    def has_ipca(self, year: int, month: int) -> bool:
        """Whether the IPCA of the month is stored."""
        return f"{year:04d}-{month:02d}" in self._ipca

    def last_cdi_day(self, day: date) -> date | None:
        """Last CDI publication day up to ``day``."""
        index = bisect_right(self._cdi_days, day)
        return self._cdi_days[index - 1] if index else None

    def _cdi_between(self, start: date, end: date) -> list[Decimal]:
        """Daily CDI rates published after ``start`` and up to ``end``."""
        low = bisect_right(self._cdi_days, start)
        high = bisect_right(self._cdi_days, end)
        return [rate for _, rate in self._cdi[low:high]]

    def business_days(self, start: date, end: date) -> Decimal:
        """Business days after ``start`` up to ``end`` (CDI days; estimated without data)."""
        if end <= start:
            return ZERO
        known = self._cdi_between(start, end)
        if known:
            return Decimal(len(known))
        return Decimal((end - start).days) * BUSINESS_DAYS_PER_YEAR / CALENDAR_DAYS_PER_YEAR

    def cdi_factor(self, start: date, end: date, share_percent: Decimal) -> Decimal:
        """Growth of money at ``share_percent`` of the CDI after ``start`` up to ``end``."""
        factor = ONE
        for daily in self._cdi_between(start, end):
            factor *= ONE + daily / HUNDRED * share_percent / HUNDRED
        return factor

    def ipca_factor(self, start: date, end: date) -> Decimal:
        """Monthly IPCA after ``start`` up to ``end``, pro rata by calendar days (unknown months add nothing)."""
        factor = ONE
        year, month = start.year, start.month
        while (year, month) <= (end.year, end.month):
            days_in_month = monthrange(year, month)[1]
            first = date(year, month, 1)
            last = date(year, month, days_in_month)
            # Days of this month after ``start`` up to ``end``.
            if start >= first:
                overlap = (min(end, last) - start).days
            else:
                overlap = (min(end, last) - first).days + 1
            rate = self._ipca.get(f"{year:04d}-{month:02d}")
            if rate is not None and overlap > 0:
                factor *= (ONE + rate / HUNDRED) ** (Decimal(overlap) / Decimal(days_in_month))
            month += 1
            if month > 12:
                year, month = year + 1, 1
        return factor


def _sorted_until(movements: tuple[MovementData, ...], day: date) -> list[MovementData]:
    """Movements up to ``day``, oldest first."""
    return sorted((m for m in movements if m.date <= day), key=lambda m: (m.date, m.id))


def position(movements: tuple[MovementData, ...] | list[MovementData]) -> tuple[Decimal, Decimal]:
    """Units held and average cost (contributions only)."""
    bought = ZERO
    cost = ZERO
    quantity = ZERO
    for m in sorted(movements, key=lambda m: (m.date, m.id)):
        units = m.quantity or ZERO
        if m.kind == "contribution":
            bought += units
            cost += units * (m.unit_price or ZERO)
            quantity += units
        else:
            quantity -= units
    return quantity, (cost / bought if bought > 0 else ZERO)


def closed_at(asset: AssetData) -> date | None:
    """Day the asset closed: maturity or "redeem all" redemption, or last unit sold."""
    closing = [m.date for m in asset.movements if m.automatic or m.closes]
    if closing:
        return min(closing)
    if asset.kind not in MARKET_KINDS or not asset.movements:
        return None
    quantity, _ = position(asset.movements)
    if quantity > EPSILON:
        return None
    return max(m.date for m in asset.movements)


def _growth(asset: AssetData, start: date, end: date, market: MarketData) -> Decimal:
    """Growth factor of an indexed asset after ``start`` up to ``end``."""
    rate = asset.rate or ZERO
    if asset.indexer == "cdi":
        return market.cdi_factor(start, end, rate)
    years = market.business_days(start, end) / BUSINESS_DAYS_PER_YEAR
    real = (ONE + rate / HUNDRED) ** years if years > 0 else ONE
    if asset.indexer == "ipca":
        return market.ipca_factor(start, end) * real
    return real


def _indexed_value(asset: AssetData, day: date, market: MarketData) -> tuple[Decimal, Decimal]:
    """Cost and gross value of a CDB/LCI/LCA ignoring the closing redemption."""
    invested = ZERO
    gross = ZERO
    for m in _sorted_until(asset.movements, day):
        if m.automatic or m.closes:
            continue
        sign = ONE if m.kind == "contribution" else -ONE
        invested += sign * m.amount
        gross += sign * m.amount * _growth(asset, m.date, day, market)
    return money(invested), money(max(gross, ZERO))


def value_at(asset: AssetData, day: date, market: MarketData) -> Valuation:
    """Cost and gross value of an active position on ``day`` (zero before it starts and once closed)."""
    closed = closed_at(asset)
    movements = _sorted_until(asset.movements, day)
    if not movements or (closed is not None and day >= closed):
        return Valuation(ZERO, ZERO, None, None)
    if asset.kind in MARKET_KINDS:
        quantity, average = position(movements)
        quote = market.price_on(asset.ticker, day)
        price, quote_day = quote if quote else (movements[-1].unit_price or average, None)
        return Valuation(money(quantity * average), money(quantity * price), price, quote_day)
    invested, gross = _indexed_value(asset, day, market)
    reference = market.last_cdi_day(day) if asset.indexer == "cdi" else None
    return Valuation(invested, gross, None, reference)


def income_tax(asset: AssetData, gain: Decimal, day: date) -> Decimal:
    """Estimated income tax on a fixed income gain held from the first contribution until ``day``."""
    if gain <= 0 or asset.kind not in FIXED_INCOME_KINDS or asset.kind in TAX_EXEMPT_KINDS:
        return ZERO
    first = min((m.date for m in asset.movements if m.kind == "contribution"), default=day)
    held = (day - first).days
    rate = next((r for max_days, r in INCOME_TAX_TABLE if held <= max_days), INCOME_TAX_LONG)
    return money(gain * rate)


def _months(start: date, end: date) -> list[tuple[int, int]]:
    """(year, month) from the month of ``start`` to the month of ``end``, inclusive."""
    months = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        months.append((year, month))
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return months


def market_covers(asset: AssetData, market: MarketData, until: date) -> bool:
    """Whether the stored indexes/quotes cover the asset from its first contribution to ``until``.

    CDI: from the first contribution to ``until`` (within COVERAGE_TOLERANCE). IPCA: every month up
    to the one before ``until`` (the current month is published later). Tesouro/B3: a quote within
    the tolerance before ``until``. Prefixed needs nothing.
    """
    contributions = [m.date for m in asset.movements if m.kind == "contribution"]
    if not contributions:
        return True
    first = min(contributions)
    if asset.kind in MARKET_KINDS:
        quote = market.price_on(asset.ticker, until)
        return quote is not None and quote[1] >= until - COVERAGE_TOLERANCE
    if asset.indexer == "cdi":
        first_day, last_day = market.first_cdi_day(), market.last_cdi_day(until)
        return (
            first_day is not None
            and last_day is not None
            and first_day <= first + COVERAGE_TOLERANCE
            and last_day >= until - COVERAGE_TOLERANCE
        )
    if asset.indexer == "ipca":
        previous_month_end = until.replace(day=1) - timedelta(days=1)
        return all(market.has_ipca(y, m) for y, m in _months(first, previous_month_end))
    return True


def maturity_redemption(
    asset: AssetData, market: MarketData, *, as_of: date
) -> SettledRedemption | None:
    """Net redemption due on the maturity date, if it passed and was not posted yet."""
    if asset.kind not in FIXED_INCOME_KINDS or asset.maturity_date is None:
        return None
    if asset.maturity_date > as_of or closed_at(asset) is not None:
        return None
    maturity = asset.maturity_date
    if not market_covers(asset, market, maturity):
        return None  # the market data job settles it once the indexes/quotes arrive
    if asset.kind in INDEXED_KINDS:
        invested, gross = _indexed_value(asset, maturity, market)
    else:
        value = value_at(asset, maturity, market)
        invested, gross = value.invested, value.gross
    if gross <= EPSILON:
        return None
    return SettledRedemption(maturity, money(gross - income_tax(asset, gross - invested, maturity)))


def realized(asset: AssetData, market: MarketData) -> Realized:
    """Result of a closed asset: what went in, what came back, the tax withheld, time held."""
    contributed = sum((m.amount for m in asset.movements if m.kind == "contribution"), ZERO)
    returned = sum((m.amount for m in asset.movements if m.kind == "redemption"), ZERO)
    closed = closed_at(asset) or max((m.date for m in asset.movements), default=date.min)
    first = min((m.date for m in asset.movements), default=closed)
    tax = ZERO
    maturity = next((m for m in asset.movements if m.automatic), None)
    if maturity is not None and asset.kind in INDEXED_KINDS:
        _, gross = _indexed_value(asset, maturity.date, market)
        tax = max(gross - maturity.amount, ZERO)
    gain = returned - contributed
    percent = money(gain / contributed * HUNDRED) if contributed > 0 else ZERO
    return Realized(
        money(contributed), money(returned), money(gain), percent, money(tax), (closed - first).days
    )


def cash_balance(
    bank_code: str, day: date, assets: list[AssetData], cash: list[CashData]
) -> Decimal:
    """Cash of one institution on ``day``."""
    total = sum((c.delta for c in cash if c.bank_code == bank_code and c.date <= day), ZERO)
    for asset in assets:
        if asset.bank_code != bank_code:
            continue
        for m in asset.movements:
            if m.date > day:
                continue
            if m.kind == "redemption":
                total += m.amount
            elif m.source == "cash":
                total -= m.amount
    return money(total)


def external_money(
    bank_code: str, day: date, assets: list[AssetData], cash: list[CashData]
) -> Decimal:
    """New money of one institution up to ``day``: outside contributions + deposits - withdrawals."""
    total = sum(
        (
            c.delta
            for c in cash
            if c.bank_code == bank_code and c.kind != "adjustment" and c.date <= day
        ),
        ZERO,
    )
    for asset in assets:
        if asset.bank_code != bank_code:
            continue
        total += sum(
            (
                m.amount
                for m in asset.movements
                if m.kind == "contribution" and m.source != "cash" and m.date <= day
            ),
            ZERO,
        )
    return money(total)
