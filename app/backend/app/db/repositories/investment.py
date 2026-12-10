"""Investments data access. User tables are always filtered by ``user_id``; market tables are
public (read here, written by the midnight job). Only flush: the unit of work commits."""

from datetime import date
from decimal import Decimal

from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.investment import (
    IndexRateORM,
    InvestmentAssetORM,
    InvestmentCashMovementORM,
    InvestmentMovementORM,
    MarketAssetORM,
    MarketQuoteORM,
)
from app.db.models.user_bank import UserBankORM

#: Most catalog rows returned to the new-asset form.
LOOKUP_LIMIT = 20


class InvestmentRepository:
    """Queries over the user's portfolio and the shared market data."""

    def __init__(self, session: AsyncSession) -> None:
        """Binds the repository to the request session."""
        self.db = session

    # ----- user data ---------------------------------------------------------------------

    async def list_assets(self, user_id: int) -> list[InvestmentAssetORM]:
        """Every asset of the user."""
        result = await self.db.execute(
            select(InvestmentAssetORM)
            .where(InvestmentAssetORM.user_id == user_id)
            .order_by(InvestmentAssetORM.id)
        )
        return list(result.scalars().all())

    async def list_movements(self, user_id: int) -> list[InvestmentMovementORM]:
        """Every asset movement of the user, oldest first."""
        result = await self.db.execute(
            select(InvestmentMovementORM)
            .where(InvestmentMovementORM.user_id == user_id)
            .order_by(InvestmentMovementORM.date, InvestmentMovementORM.id)
        )
        return list(result.scalars().all())

    async def list_cash(self, user_id: int) -> list[InvestmentCashMovementORM]:
        """Every cash movement of the user, oldest first."""
        result = await self.db.execute(
            select(InvestmentCashMovementORM)
            .where(InvestmentCashMovementORM.user_id == user_id)
            .order_by(InvestmentCashMovementORM.date, InvestmentCashMovementORM.id)
        )
        return list(result.scalars().all())

    async def get_asset(self, user_id: int, asset_id: int) -> InvestmentAssetORM | None:
        """One asset of the user, or None (another user's asset is None too)."""
        result = await self.db.execute(
            select(InvestmentAssetORM).where(
                InvestmentAssetORM.id == asset_id, InvestmentAssetORM.user_id == user_id
            )
        )
        return result.scalar_one_or_none()

    async def get_movement(
        self, user_id: int, asset_id: int, movement_id: int
    ) -> InvestmentMovementORM | None:
        """One movement of one of the user's assets, or None."""
        result = await self.db.execute(
            select(InvestmentMovementORM).where(
                InvestmentMovementORM.id == movement_id,
                InvestmentMovementORM.asset_id == asset_id,
                InvestmentMovementORM.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def add(
        self, row: InvestmentAssetORM | InvestmentMovementORM | InvestmentCashMovementORM
    ) -> None:
        """Adds a user row (the caller set ``user_id``) and flushes to get its id."""
        self.db.add(row)
        await self.db.flush()

    async def delete_asset(self, asset: InvestmentAssetORM) -> None:
        """Deletes an asset and its movements."""
        await self.db.execute(
            delete(InvestmentMovementORM).where(
                InvestmentMovementORM.asset_id == asset.id,
                InvestmentMovementORM.user_id == asset.user_id,
            )
        )
        await self.db.delete(asset)
        await self.db.flush()

    async def delete_movement(self, movement: InvestmentMovementORM) -> None:
        """Deletes one movement."""
        await self.db.delete(movement)
        await self.db.flush()

    async def bank_names(self, user_id: int) -> dict[str, str]:
        """bank_code -> name of the user's banks (Configurações)."""
        result = await self.db.execute(
            select(UserBankORM.bank_code, UserBankORM.bank_name).where(
                UserBankORM.user_id == user_id
            )
        )
        return {code: name for code, name in result.all()}

    # ----- market data (public, read only here) ------------------------------------------

    async def quotes(self, symbols: set[str]) -> dict[str, list[tuple[date, Decimal]]]:
        """Daily closes of the given symbols (B3 tickers and Tesouro titles)."""
        if not symbols:
            return {}
        result = await self.db.execute(
            select(MarketQuoteORM.symbol, MarketQuoteORM.date, MarketQuoteORM.price).where(
                MarketQuoteORM.symbol.in_(symbols)
            )
        )
        quotes: dict[str, list[tuple[date, Decimal]]] = {}
        for symbol, day, price in result.all():
            quotes.setdefault(symbol, []).append((day, Decimal(price)))
        return quotes

    async def index_series(self, series: str, since: date) -> list[tuple[date, Decimal]]:
        """Values of an index series (cdi | ipca) from ``since`` on."""
        result = await self.db.execute(
            select(IndexRateORM.date, IndexRateORM.value)
            .where(IndexRateORM.series == series, IndexRateORM.date >= since)
            .order_by(IndexRateORM.date)
        )
        return [(day, Decimal(value)) for day, value in result.all()]

    async def catalog_search(self, kinds: set[str], text: str) -> list[MarketAssetORM]:
        """Catalog rows of the given kinds matching the text (code or name), with a price."""
        query = select(MarketAssetORM).where(
            MarketAssetORM.kind.in_(kinds), MarketAssetORM.last_price.is_not(None)
        )
        if text:
            pattern = f"%{text}%"
            query = query.where(
                or_(MarketAssetORM.symbol.ilike(pattern), MarketAssetORM.name.ilike(pattern))
            )
        result = await self.db.execute(query.order_by(MarketAssetORM.symbol).limit(LOOKUP_LIMIT))
        return list(result.scalars().all())

    async def catalog_entry(self, symbol: str) -> MarketAssetORM | None:
        """Catalog row of one symbol (used to copy a Tesouro title's maturity)."""
        result = await self.db.execute(
            select(MarketAssetORM).where(MarketAssetORM.symbol == symbol)
        )
        return result.scalars().first()
