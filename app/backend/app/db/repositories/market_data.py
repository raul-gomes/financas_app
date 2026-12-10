"""Writes of the shared market tables (``index_rates``, ``market_quotes``, ``market_assets``) and the
cross-user reads the midnight job needs. Only the job uses it; it never returns user data to a
route. Upserts are idempotent (unique keys), so a repeated run rewrites the same rows."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select, union_all
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.investment import (
    IndexRateORM,
    InvestmentAssetORM,
    InvestmentCashMovementORM,
    InvestmentMovementORM,
    MarketAssetORM,
    MarketQuoteORM,
)
from app.services.investment_valuation import MARKET_KINDS

#: Rows per INSERT ... ON CONFLICT statement (keeps the parameter count bounded).
UPSERT_CHUNK = 500


@dataclass(frozen=True)
class DateBounds:
    """First and last stored day."""

    first: date
    last: date


@dataclass(frozen=True)
class Holding:
    """A symbol held in some portfolio: its kind and the first day it was bought."""

    kind: str
    since: date


@dataclass(frozen=True)
class CatalogRow:
    """One catalog entry (B3 asset or Tesouro title) with its last price."""

    symbol: str
    name: str
    kind: str
    last_price: Decimal
    maturity_date: date | None = None


class MarketDataRepository:
    """Market data upserts and job reads over every user."""

    def __init__(self, session: AsyncSession) -> None:
        """Binds the repository to the job session."""
        self.db = session

    def _insert(self, model):
        """Dialect INSERT with ON CONFLICT support (PostgreSQL in production, SQLite in tests)."""
        dialect = self.db.bind.dialect.name
        return (postgresql if dialect == "postgresql" else sqlite).insert(model)

    async def _upsert(self, model, rows: list[dict], keys: list[str], updates: list[str]) -> None:
        for start in range(0, len(rows), UPSERT_CHUNK):
            statement = self._insert(model).values(rows[start : start + UPSERT_CHUNK])
            statement = statement.on_conflict_do_update(
                index_elements=keys,
                set_={column: statement.excluded[column] for column in updates},
            )
            await self.db.execute(statement)

    # ----- reads ---------------------------------------------------------------------------

    async def earliest_activity(self) -> date | None:
        """First movement or cash day of any user (where the index series must start)."""
        days = union_all(
            select(func.min(InvestmentMovementORM.date).label("day")),
            select(func.min(InvestmentCashMovementORM.date).label("day")),
        ).subquery()
        return (await self.db.execute(select(func.min(days.c.day)))).scalar()

    async def holdings(self) -> dict[str, Holding]:
        """Symbol -> kind and first purchase day, over the market assets of every user."""
        result = await self.db.execute(
            select(
                InvestmentAssetORM.ticker,
                InvestmentAssetORM.kind,
                func.min(InvestmentMovementORM.date),
            )
            .join(InvestmentMovementORM, InvestmentMovementORM.asset_id == InvestmentAssetORM.id)
            .where(
                InvestmentAssetORM.kind.in_(MARKET_KINDS), InvestmentAssetORM.ticker.is_not(None)
            )
            .group_by(InvestmentAssetORM.ticker, InvestmentAssetORM.kind)
        )
        holdings: dict[str, Holding] = {}
        for symbol, kind, since in result.all():
            known = holdings.get(symbol)
            if known is None or since < known.since:
                holdings[symbol] = Holding(kind=kind, since=since)
        return holdings

    async def user_ids_with_assets(self) -> list[int]:
        """Users that own at least one asset (whose maturities the job settles)."""
        result = await self.db.execute(
            select(InvestmentAssetORM.user_id).distinct().order_by(InvestmentAssetORM.user_id)
        )
        return list(result.scalars().all())

    async def index_bounds(self, series: str) -> DateBounds | None:
        """First and last stored day of an index series, or None when empty."""
        first, last = (
            await self.db.execute(
                select(func.min(IndexRateORM.date), func.max(IndexRateORM.date)).where(
                    IndexRateORM.series == series
                )
            )
        ).one()
        return DateBounds(first, last) if first is not None else None

    async def quote_bounds(self, source: str) -> dict[str, DateBounds]:
        """Symbol -> first and last stored quote day, for one source."""
        result = await self.db.execute(
            select(
                MarketQuoteORM.symbol, func.min(MarketQuoteORM.date), func.max(MarketQuoteORM.date)
            )
            .where(MarketQuoteORM.source == source)
            .group_by(MarketQuoteORM.symbol)
        )
        return {symbol: DateBounds(first, last) for symbol, first, last in result.all()}

    async def catalog_size(self, source: str) -> int:
        """Catalog rows of one source."""
        return (
            await self.db.execute(
                select(func.count())
                .select_from(MarketAssetORM)
                .where(MarketAssetORM.source == source)
            )
        ).scalar_one()

    # ----- writes --------------------------------------------------------------------------

    async def upsert_index_rates(self, series: str, rows: list[tuple[date, Decimal]]) -> None:
        """Stores (day, value) of an index series."""
        await self._upsert(
            IndexRateORM,
            [{"series": series, "date": day, "value": value} for day, value in rows],
            keys=["series", "date"],
            updates=["value"],
        )

    async def upsert_quotes(self, source: str, rows: list[tuple[str, date, Decimal]]) -> None:
        """Stores (symbol, day, price) quotes of one source."""
        await self._upsert(
            MarketQuoteORM,
            [
                {"source": source, "symbol": symbol, "date": day, "price": price}
                for symbol, day, price in rows
            ],
            keys=["source", "symbol", "date"],
            updates=["price"],
        )

    async def upsert_catalog(self, source: str, rows: list[CatalogRow]) -> None:
        """Stores catalog entries of one source (name, kind, maturity and last price)."""
        await self._upsert(
            MarketAssetORM,
            [
                {
                    "source": source,
                    "symbol": row.symbol,
                    "name": row.name,
                    "kind": row.kind,
                    "maturity_date": row.maturity_date,
                    "last_price": row.last_price,
                    "updated_at": func.now(),
                }
                for row in rows
            ],
            keys=["source", "symbol"],
            updates=["name", "kind", "maturity_date", "last_price", "updated_at"],
        )
