"""Investments market data job (docs/plano_investimentos.md, "Rotina da meia-noite").

Runs when the API starts (the home PC is usually off at midnight) and every day at
``RUN_AT`` in São Paulo; a lighter run follows every investment write. Each run:

1. **Indexes** (BCB): CDI and IPCA from the first movement of any user up to today, fetching
   only what is missing (older days for a backdated asset, newer days since the last run).
2. **Tesouro** (official CSV): the latest price of every title for the catalog, and the
   daily prices of the held titles since their first purchase.
3. **B3** (brapi list, no token): catalog of stocks/units/FIIs/ETFs/BDRs and today's price of
   the held tickers. A held ticker missing from the list uses the token quote when
   ``BRAPI_TOKEN`` is set.
4. **Maturities**: posts the due automatic redemptions of every user.

A failing source is logged (no token in the message) and the others still run: the screen
keeps the last stored quote and shows its date. Only one replica runs at a time (advisory lock).
"""

from __future__ import annotations

import asyncio
from contextlib import AsyncExitStack, suppress
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Protocol
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.advisory_lock import MARKET_DATA_JOB_LOCK_KEY, try_advisory_lock
from app.core.config import Config
from app.core.database import AsyncSessionLocal, engine
from app.core.errors import UpstreamError
from app.core.unit_of_work import UnitOfWork
from app.db.models.user import UserORM
from app.db.repositories.market_data import CatalogRow, DateBounds, MarketDataRepository
from app.logger import logger
from app.services.brapi_client import (
    BrapiCatalogClient,
    BrapiCatalogItem,
    BrapiClient,
    BrapiQuote,
)
from app.services.investment_service import InvestmentService
from app.services.market_sources import (
    CDI_SERIES,
    IPCA_SERIES,
    BcbClient,
    TesouroClient,
    TesouroPrice,
)

TIMEZONE = ZoneInfo("America/Sao_Paulo")
#: Daily run, a few minutes after midnight (the previous day is closed by then).
RUN_AT = time(0, 5)
#: Wait after the API starts before the catch-up run (lets the stack settle).
STARTUP_DELAY_SECONDS = 60
#: B3 opens at 10:00; before that the list still shows the previous session's close.
B3_OPEN = time(10, 0)
SATURDAY = 5
INDEX_SERIES = (("cdi", CDI_SERIES), ("ipca", IPCA_SERIES))
B3_KINDS = frozenset({"stock", "fii", "etf", "bdr"})
LOG = "[job-mercado]"


class IndexSource(Protocol):
    async def series(self, code: int, start: date, end: date) -> list: ...


class TesouroSource(Protocol):
    async def prices(self) -> list[TesouroPrice]: ...


class CatalogSource(Protocol):
    async def catalog(self) -> list[BrapiCatalogItem]: ...


class QuoteSource(Protocol):
    async def quotes(self, symbols: list[str]) -> list[BrapiQuote]: ...


@dataclass
class MarketSources:
    """The job's data sources (fakes in tests)."""

    bcb: IndexSource
    tesouro: TesouroSource
    catalog: CatalogSource
    quotes: QuoteSource | None = None  # brapi with token: only for tickers missing from the list


@dataclass
class UpdateReport:
    """What one run stored, and which steps failed."""

    index_rows: int = 0
    tesouro_quotes: int = 0
    b3_quotes: int = 0
    catalog_rows: int = 0
    settled_users: int = 0
    skipped: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def previous_weekday(day: date) -> date:
    """The last Monday-to-Friday strictly before ``day``."""
    day -= timedelta(days=1)
    while day.weekday() >= SATURDAY:
        day -= timedelta(days=1)
    return day


def b3_session_day(now: datetime) -> date:
    """Trading day whose price the brapi list shows at ``now`` (São Paulo; holidays ignored)."""
    local = now.astimezone(TIMEZONE)
    if local.weekday() < SATURDAY and local.time() >= B3_OPEN:
        return local.date()
    return previous_weekday(local.date())


def _missing_ranges(want: date, today: date, stored: DateBounds | None) -> list[tuple[date, date]]:
    """Ranges to fetch so the series covers [want, today]."""
    if stored is None:
        return [(want, today)]
    ranges = []
    if want < stored.first:
        ranges.append((want, stored.first - timedelta(days=1)))
    if stored.last < today:
        ranges.append((stored.last + timedelta(days=1), today))
    return ranges


class MarketDataUpdater:
    """One run of the job over a session it commits step by step."""

    def __init__(
        self, session: AsyncSession, sources: MarketSources, now: datetime, *, force: bool
    ) -> None:
        """``force`` refreshes the prices even when today's are stored (daily and startup runs)."""
        self.session = session
        self.sources = sources
        self.now = now.astimezone(TIMEZONE)
        self.today = self.now.date()
        self.force = force
        self.repo = MarketDataRepository(session)
        self.report = UpdateReport()

    async def run(self) -> UpdateReport:
        """Every step; a failing one is logged and the next still runs."""
        holdings = await self.repo.holdings()
        steps = (
            ("indices", self._indexes),
            ("tesouro", lambda: self._tesouro(holdings)),
            ("b3", lambda: self._b3(holdings)),
            ("vencimentos", self._settle),
        )
        for name, step in steps:
            try:
                await step()
                await self.session.commit()
            except UpstreamError as exc:
                await self.session.rollback()
                self.report.errors.append(name)
                logger.warning(f"{LOG} {name}: {exc.message}")
        return self.report

    async def _indexes(self) -> None:
        start = await self.repo.earliest_activity()
        if start is None:
            self.report.skipped.append("indices")
            return
        for series, code in INDEX_SERIES:
            want = start if series == "cdi" else start.replace(day=1)
            for first, last in _missing_ranges(
                want, self.today, await self.repo.index_bounds(series)
            ):
                rows = await self.sources.bcb.series(code, first, last)
                await self.repo.upsert_index_rates(series, rows)
                self.report.index_rows += len(rows)

    async def _tesouro(self, holdings) -> None:
        held = {s: h.since for s, h in holdings.items() if h.kind == "tesouro"}
        stored = await self.repo.quote_bounds("tesouro")
        backfill = any(s not in stored or since < stored[s].first for s, since in held.items())
        latest = max((b.last for b in stored.values()), default=None)
        fresh = latest is not None and latest >= previous_weekday(self.today)
        if not self.force and not backfill and fresh and await self.repo.catalog_size("tesouro"):
            self.report.skipped.append("tesouro")
            return
        prices = await self.sources.tesouro.prices()
        if not prices:
            return
        newest = max(p.date for p in prices)
        await self.repo.upsert_catalog(
            "tesouro",
            [
                CatalogRow(p.symbol, p.name, "tesouro", p.price, p.maturity_date)
                for p in prices
                if p.date == newest
            ],
        )
        rows = [
            (p.symbol, p.date, p.price)
            for p in prices
            if p.symbol in held
            and p.date >= held[p.symbol]
            and not (
                p.symbol in stored and stored[p.symbol].first <= p.date <= stored[p.symbol].last
            )
        ]
        await self.repo.upsert_quotes("tesouro", rows)
        self.report.tesouro_quotes += len(rows)

    async def _b3(self, holdings) -> None:
        held = sorted(s for s, h in holdings.items() if h.kind in B3_KINDS)
        session_day = b3_session_day(self.now)
        stored = await self.repo.quote_bounds("brapi")
        fresh = all(s in stored and stored[s].last >= session_day for s in held)
        if not self.force and fresh and await self.repo.catalog_size("brapi"):
            self.report.skipped.append("b3")
            return
        items = await self.sources.catalog.catalog()
        priced = [i for i in items if i.close is not None and i.close > 0]
        await self.repo.upsert_catalog(
            "brapi", [CatalogRow(i.symbol, i.name, i.kind, i.close) for i in priced]
        )
        self.report.catalog_rows += len(priced)
        closes = {i.symbol: i.close for i in priced}
        rows = [(s, session_day, closes[s]) for s in held if s in closes]
        missing = [s for s in held if s not in closes]
        if missing and self.sources.quotes is not None:
            for quote in await self.sources.quotes.quotes(missing):
                if quote.price is not None and quote.price > 0:
                    rows.append(
                        (quote.requested_symbol, quote.quote_date or session_day, quote.price)
                    )
        elif missing:
            logger.warning(
                f"{LOG} sem cotação na lista da brapi (e sem BRAPI_TOKEN): {', '.join(missing)}"
            )
        await self.repo.upsert_quotes("brapi", rows)
        self.report.b3_quotes += len(rows)

    async def _settle(self) -> None:
        for user_id in await self.repo.user_ids_with_assets():
            user = await self.session.get(UserORM, user_id)
            if user is None:
                continue
            await InvestmentService(
                UnitOfWork(self.session), user, today=self.today
            ).settle_maturities()
            self.report.settled_users += 1


# ----- scheduling --------------------------------------------------------------------------

_triggered: set[asyncio.Task] = set()
#: A write arrived while a triggered run was going: run once more when it ends.
_rerun_requested = False


async def run_market_update_once(
    *, force: bool = True, now: datetime | None = None
) -> UpdateReport | None:
    """One locked run with the real sources; None when another replica holds the lock."""
    async with try_advisory_lock(engine, MARKET_DATA_JOB_LOCK_KEY) as acquired:
        if not acquired:
            logger.info(f"{LOG} outra réplica está atualizando; rodada ignorada")
            return None
        async with AsyncExitStack() as stack:
            bcb = await stack.enter_async_context(BcbClient())
            tesouro = await stack.enter_async_context(TesouroClient())
            catalog = await stack.enter_async_context(BrapiCatalogClient())
            quotes = (
                await stack.enter_async_context(
                    BrapiClient(
                        Config.BRAPI_TOKEN, max_symbols_per_request=Config.BRAPI_MAX_SYMBOLS
                    )
                )
                if Config.BRAPI_TOKEN
                else None
            )
            session = await stack.enter_async_context(AsyncSessionLocal())
            sources = MarketSources(bcb=bcb, tesouro=tesouro, catalog=catalog, quotes=quotes)
            updater = MarketDataUpdater(
                session, sources, now or datetime.now(TIMEZONE), force=force
            )
            report = await updater.run()
        logger.info(f"{LOG} rodada concluída: {report}")
        return report


def seconds_until_next_run(now: datetime) -> float:
    """Seconds from ``now`` to the next RUN_AT in São Paulo."""
    local = now.astimezone(TIMEZONE)
    target = datetime.combine(local.date(), RUN_AT, tzinfo=TIMEZONE)
    if target <= local:
        target = datetime.combine(local.date() + timedelta(days=1), RUN_AT, tzinfo=TIMEZONE)
    return (target - local).total_seconds()


async def _job_loop() -> None:
    await asyncio.sleep(STARTUP_DELAY_SECONDS)
    while True:
        try:
            await run_market_update_once(force=True)
        except Exception:  # the loop must survive any failure; it is logged with the traceback
            logger.opt(exception=True).error(f"{LOG} rodada falhou")
        await asyncio.sleep(seconds_until_next_run(datetime.now(TIMEZONE)))


async def start_market_data_job() -> asyncio.Task:
    """Starts the job in background; RuntimeError when disabled (MARKET_DATA_JOB_ENABLED)."""
    if not Config.MARKET_DATA_JOB_ENABLED:
        raise RuntimeError("MARKET_DATA_JOB_ENABLED=false")
    return asyncio.get_running_loop().create_task(_job_loop(), name="market-data-job")


async def stop_market_data_job(task: asyncio.Task | None) -> None:
    """Cancels the job task (shutdown)."""
    if task is None:
        return
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task


async def _triggered_run() -> None:
    """Light runs until no write asked for another one meanwhile."""
    global _rerun_requested
    while True:
        _rerun_requested = False
        try:
            await run_market_update_once(force=False)
        except Exception:  # background side effect of a write: logged, never raised to anyone
            logger.opt(exception=True).error(f"{LOG} rodada após gravação falhou")
        if not _rerun_requested:
            return


async def trigger_market_update() -> None:
    """After-commit callback of investment writes: a light run in background, one at a time; a
    write during a run makes it run again at the end (so its new ticker or date is covered)."""
    global _rerun_requested
    if not Config.MARKET_DATA_JOB_ENABLED:
        return
    if _triggered:
        _rerun_requested = True
        return
    task = asyncio.get_running_loop().create_task(_triggered_run(), name="market-data-trigger")
    _triggered.add(task)
    task.add_done_callback(_triggered.discard)
