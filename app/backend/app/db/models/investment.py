"""Investment portfolio tables (docs/plano_investimentos.md).

User data (always filtered by ``user_id``): assets, their movements and the cash movements.
Public market data shared by every user and written only by the midnight job: quotes, index
rates and the asset catalog (B3 tickers and Tesouro titles for the new-asset form).

Money is ``Numeric`` (exact decimals): 2 places for amounts, 8 for units and unit prices.
"""

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)

from app.db.base import Base

MONEY = Numeric(18, 2)
UNITS = Numeric(20, 8)
#: Asset ticker / Tesouro title code and market symbol length.
SYMBOL_LENGTH = 32
KIND_LENGTH = 16
BANK_CODE_LENGTH = 16


class InvestmentAssetORM(Base):
    """One position of a user: what it is and where it is (institution = bank_code)."""

    __tablename__ = "investment_assets"

    id = Column(Integer, primary_key=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind = Column(
        String(KIND_LENGTH), nullable=False
    )  # cdb | lci | lca | tesouro | stock | fii | etf | bdr
    name = Column(String(120), nullable=False)
    ticker = Column(String(SYMBOL_LENGTH), nullable=True)
    bank_code = Column(String(BANK_CODE_LENGTH), nullable=False)
    indexer = Column(String(KIND_LENGTH), nullable=True)  # cdi | ipca | prefixed
    rate = Column(Numeric(10, 4), nullable=True)
    maturity_date = Column(Date, nullable=True)
    currency = Column(String(3), nullable=False, server_default="BRL")
    created_at = Column(DateTime, server_default=func.now())


class InvestmentMovementORM(Base):
    """Contribution or redemption of an asset (``automatic`` = posted at maturity by the job)."""

    __tablename__ = "investment_movements"
    __table_args__ = (Index("ix_investment_movements_user_date", "user_id", "date"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    asset_id = Column(
        Integer, ForeignKey("investment_assets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind = Column(String(KIND_LENGTH), nullable=False)  # contribution | redemption
    source = Column(String(KIND_LENGTH), nullable=True)  # cash | external (contributions)
    automatic = Column(Boolean, nullable=False, server_default="false", default=False)
    closes = Column(Boolean, nullable=False, server_default="false", default=False)
    date = Column(Date, nullable=False)
    quantity = Column(UNITS, nullable=True)
    unit_price = Column(UNITS, nullable=True)
    amount = Column(MONEY, nullable=False)
    created_at = Column(DateTime, server_default=func.now())


class InvestmentCashMovementORM(Base):
    """Deposit, withdrawal or adjustment of a user's cash at one institution (signed delta)."""

    __tablename__ = "investment_cash_movements"
    __table_args__ = (Index("ix_investment_cash_user_bank", "user_id", "bank_code"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    bank_code = Column(String(BANK_CODE_LENGTH), nullable=False)
    kind = Column(String(KIND_LENGTH), nullable=False)  # deposit | withdrawal | adjustment
    date = Column(Date, nullable=False)
    delta = Column(MONEY, nullable=False)
    created_at = Column(DateTime, server_default=func.now())


class MarketQuoteORM(Base):
    """Daily close of a B3 ticker (brapi) or Tesouro title (official selling price)."""

    __tablename__ = "market_quotes"
    __table_args__ = (
        UniqueConstraint("source", "symbol", "date", name="uq_market_quotes_source_symbol_date"),
    )

    id = Column(Integer, primary_key=True)
    source = Column(String(KIND_LENGTH), nullable=False)  # brapi | tesouro
    symbol = Column(String(SYMBOL_LENGTH), nullable=False)
    date = Column(Date, nullable=False)
    price = Column(UNITS, nullable=False)


class IndexRateORM(Base):
    """Index value of a day (CDI, daily %) or month (IPCA, monthly %, first day of the month)."""

    __tablename__ = "index_rates"
    __table_args__ = (UniqueConstraint("series", "date", name="uq_index_rates_series_date"),)

    id = Column(Integer, primary_key=True)
    series = Column(String(KIND_LENGTH), nullable=False)  # cdi | ipca
    date = Column(Date, nullable=False)
    value = Column(Numeric(12, 8), nullable=False)


class MarketAssetORM(Base):
    """Catalog for the new-asset form: B3 tickers and Tesouro titles with the last price."""

    __tablename__ = "market_assets"
    __table_args__ = (UniqueConstraint("source", "symbol", name="uq_market_assets_source_symbol"),)

    id = Column(Integer, primary_key=True)
    source = Column(String(KIND_LENGTH), nullable=False)  # brapi | tesouro
    symbol = Column(String(SYMBOL_LENGTH), nullable=False)
    name = Column(String(160), nullable=False)
    kind = Column(String(KIND_LENGTH), nullable=False)  # stock | fii | etf | bdr | tesouro
    maturity_date = Column(Date, nullable=True)  # Tesouro titles
    last_price = Column(UNITS, nullable=True)
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())
