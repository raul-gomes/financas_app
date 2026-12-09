"""Investments DTOs: the contract of the /investments screen.

Mirrors ``app/frontend/src/schemas/investments.ts`` (screen = contract, BFF). Requests are
validated here (shape and ranges); rules that need data (cash balance, units held, closed
asset) live in ``InvestmentService``. Dates are ISO (``YYYY-MM-DD``).
"""

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

AssetKind = Literal["cdb", "lci", "lca", "tesouro", "stock", "fii", "etf", "bdr"]
Indexer = Literal["cdi", "ipca", "prefixed"]
MovementKind = Literal["contribution", "redemption"]
MoneySource = Literal["cash", "external"]
CashKind = Literal["deposit", "withdrawal", "adjustment"]
HistoryKind = Literal[
    "contribution", "redemption", "maturity", "deposit", "withdrawal", "adjustment"
]
Period = Literal["1m", "6m", "1y", "all"]
MovementFilter = Literal["all", "contribution", "redemption", "cash"]
AllocationGroup = Literal["bank", "tesouro", "fii", "stock", "fund"]

#: Kinds held in units with a market price; the others are valued by an indexer.
MARKET_KINDS = frozenset({"tesouro", "stock", "fii", "etf", "bdr"})
INDEXED_KINDS = frozenset({"cdb", "lci", "lca"})
NAME_MAX = 120
SYMBOL_MAX = 32
BANK_CODE_MAX = 16
#: Biggest money value accepted (fits Numeric(18, 2)).
MONEY_MAX = Decimal("9999999999999999.99")
RATE_MAX = Decimal("1000")


class MovementCreate(BaseModel):
    """Contribution or redemption. Units x price for B3/Tesouro, an amount for CDB/LCI/LCA."""

    model_config = ConfigDict(extra="forbid")

    kind: MovementKind
    source: MoneySource | None = None
    date: date
    quantity: Decimal | None = Field(default=None, gt=0, max_digits=20, decimal_places=8)
    unit_price: Decimal | None = Field(default=None, gt=0, max_digits=20, decimal_places=8)
    amount: Decimal | None = Field(
        default=None, gt=0, le=MONEY_MAX, max_digits=18, decimal_places=2
    )
    redeem_all: bool = False

    @model_validator(mode="after")
    def _shape(self) -> "MovementCreate":
        """Units and price together, or an amount; contributions say where the money comes from."""
        units = self.quantity is not None and self.unit_price is not None
        if not units and self.amount is None:
            raise ValueError("Informe quantidade e preço, ou o valor")
        if (self.quantity is None) != (self.unit_price is None):
            raise ValueError("Quantidade e preço vão juntos")
        if self.kind == "contribution" and self.source is None:
            self.source = "external"
        if self.kind == "redemption":
            self.source = None
        if self.kind == "contribution" and self.redeem_all:
            raise ValueError("'Tudo' só vale para resgate")
        return self


class AssetUpdate(BaseModel):
    """Editable fields of an asset (movements change separately)."""

    model_config = ConfigDict(extra="forbid")

    bank_code: str = Field(min_length=1, max_length=BANK_CODE_MAX)
    name: str = Field(min_length=1, max_length=NAME_MAX)
    indexer: Indexer | None = None
    rate: Decimal | None = Field(default=None, gt=0, le=RATE_MAX)
    maturity_date: date | None = None


class AssetCreate(AssetUpdate):
    """New asset with its first contribution."""

    kind: AssetKind
    ticker: str | None = Field(default=None, max_length=SYMBOL_MAX)
    first_movement: MovementCreate

    @model_validator(mode="after")
    def _kind_fields(self) -> "AssetCreate":
        """Market assets need a ticker and units; CDB/LCI/LCA need indexer, rate and maturity."""
        movement = self.first_movement
        if movement.kind != "contribution":
            raise ValueError("O primeiro movimento é um aporte")
        if self.kind in MARKET_KINDS:
            if not self.ticker:
                raise ValueError("Informe o código do ativo")
            if movement.quantity is None:
                raise ValueError("Informe quantidade e preço")
            self.ticker = self.ticker.strip().upper()
            self.indexer = None
            self.rate = None
        else:
            if self.indexer is None or self.rate is None or self.maturity_date is None:
                raise ValueError("Informe indexador, taxa e vencimento")
            if movement.amount is None:
                raise ValueError("Informe o valor aplicado")
            if self.maturity_date <= movement.date:
                raise ValueError("O vencimento deve ser depois da aplicação")
            self.ticker = None
        return self


class CashMovementCreate(BaseModel):
    """Deposit, withdrawal or adjustment (``amount`` = the correct balance)."""

    model_config = ConfigDict(extra="forbid")

    kind: CashKind
    bank_code: str = Field(min_length=1, max_length=BANK_CODE_MAX)
    date: date
    amount: Decimal = Field(ge=0, le=MONEY_MAX, max_digits=18, decimal_places=2)

    @model_validator(mode="after")
    def _positive(self) -> "CashMovementCreate":
        """Only an adjustment may set the balance to zero."""
        if self.kind != "adjustment" and self.amount <= 0:
            raise ValueError("Informe um valor maior que zero")
        return self


class MaturityAmountUpdate(BaseModel):
    """Amount really received at maturity."""

    model_config = ConfigDict(extra="forbid")

    amount: Decimal = Field(gt=0, le=MONEY_MAX, max_digits=18, decimal_places=2)


class RealizedResponse(BaseModel):
    contributed: float
    returned: float
    gain: float
    gain_percent: float
    tax: float
    days_held: int


class AssetResponse(BaseModel):
    """One position with its valuation (screen: rows of "Meus investimentos" and the detail)."""

    id: int
    kind: AssetKind
    name: str
    ticker: str | None
    bank_code: str
    bank_name: str
    indexer: Indexer | None
    rate: float | None
    maturity_date: date | None
    currency: Literal["BRL"]
    quantity: float | None
    average_price: float | None
    last_price: float | None
    invested: float
    gross: float
    net_estimated: float
    gain: float
    gain_percent: float
    quote_date: date
    quote_stale: bool
    status: Literal["active", "closed"]
    closed_at: date | None
    realized: RealizedResponse | None


class MovementResponse(BaseModel):
    id: int
    kind: MovementKind
    source: MoneySource | None
    automatic: bool
    closes: bool
    date: date
    quantity: float | None
    unit_price: float | None
    amount: float


class AssetDetailResponse(BaseModel):
    asset: AssetResponse
    movements: list[MovementResponse]


class InstitutionTotal(BaseModel):
    bank_code: str
    bank_name: str
    gross: float


class CashBank(BaseModel):
    bank_code: str
    bank_name: str
    amount: float


class CashResponse(BaseModel):
    total: float
    by_bank: list[CashBank]


class PortfolioTotals(BaseModel):
    invested: float
    gross: float
    applied: float
    cash: float
    net_estimated: float
    gain: float
    gain_percent: float
    fixed_income: float
    variable_income: float


class AllocationRow(BaseModel):
    group: AllocationGroup
    label: str
    value: float
    share: float


class SeriesPoint(BaseModel):
    date: date
    invested: float
    gross: float


class PortfolioOverviewResponse(BaseModel):
    """Everything the screen reads in one call (filters: institution, period)."""

    as_of: date
    period: Period
    institution: str | None
    institutions: list[InstitutionTotal]
    totals: PortfolioTotals
    cash: CashResponse
    allocation: list[AllocationRow]
    series: list[SeriesPoint]
    assets: list[AssetResponse]
    closed_assets: list[AssetResponse]


class HistoryItem(BaseModel):
    key: str
    kind: HistoryKind
    date: date
    amount: float
    quantity: float | None
    unit_price: float | None
    source: MoneySource | None
    asset_id: int | None
    asset_name: str | None
    asset_kind: AssetKind | None
    ticker: str | None
    bank_code: str
    bank_name: str


class HistoryTotals(BaseModel):
    contributed: float
    redeemed: float
    net: float
    count: int


class MonthlyTotal(BaseModel):
    month: str
    contributed: float
    redeemed: float


class MovementHistoryResponse(BaseModel):
    """Page of the history with totals and monthly sums of the whole filter."""

    items: list[HistoryItem]
    totals: HistoryTotals
    monthly: list[MonthlyTotal]
    total: int
    limit: int
    has_more: bool
    next_cursor: str | None


class LookupItem(BaseModel):
    ticker: str
    name: str
    kind: AssetKind
    last_price: float
