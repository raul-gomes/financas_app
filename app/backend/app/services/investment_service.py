"""Investments service: the portfolio use cases of the authenticated user.

route -> service -> repository (AGENTS.md). Every repository call receives ``self.user.id``.
Valuation is delegated to the pure engine (``investment_valuation``); this module loads rows,
maps them into the engine's dataclasses, enforces the rules that need data (cash balance, units
held, closed asset) and builds the screen DTOs. Writes only flush; the unit of work commits.
Maturities are settled on every write here and every night by the job.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from dateutil.relativedelta import relativedelta

from app.core.errors import NotFoundError, ValidationError
from app.core.unit_of_work import UnitOfWork
from app.db.models.investment import (
    InvestmentAssetORM,
    InvestmentCashMovementORM,
    InvestmentMovementORM,
)
from app.db.models.user import UserORM
from app.db.repositories.investment import InvestmentRepository
from app.schemas.investments import (
    MARKET_KINDS,
    AllocationRow,
    AssetCreate,
    AssetDetailResponse,
    AssetResponse,
    AssetUpdate,
    CashBank,
    CashMovementCreate,
    CashResponse,
    HistoryItem,
    HistoryTotals,
    InstitutionTotal,
    LookupItem,
    MonthlyTotal,
    MovementCreate,
    MovementHistoryResponse,
    MovementResponse,
    PortfolioOverviewResponse,
    PortfolioTotals,
    RealizedResponse,
    SeriesPoint,
)
from app.services.investment_valuation import (
    EPSILON,
    FIXED_INCOME_KINDS,
    INDEXED_KINDS,
    ZERO,
    AssetData,
    CashData,
    MarketData,
    MovementData,
    cash_balance,
    closed_at,
    external_money,
    income_tax,
    maturity_redemption,
    money,
    position,
    realized,
    value_at,
)

TIMEZONE = ZoneInfo("America/Sao_Paulo")
NOT_FOUND = "Investimento não encontrado"
MOVEMENT_NOT_FOUND = "Movimento não encontrado"
FUTURE_DATE = "A data não pode ser futura"
CLOSED = "Investimento encerrado: cadastre um novo para aplicar de novo"
PERIOD_MONTHS = {"1m": 1, "6m": 6, "1y": 12}
#: Above this span the chart uses weekly points (plus the last day) to stay light.
DAILY_SERIES_MAX_DAYS = 190
WEEKLY_STEP_DAYS = 7
HISTORY_MAX_LIMIT = 100
HUNDRED = Decimal("100")

#: Allocation groups of "Investido por tipo" (the screen shows them as they come).
ALLOCATION_GROUPS: tuple[tuple[str, str, frozenset[str]], ...] = (
    ("bank", "CDB, LCI e LCA", frozenset({"cdb", "lci", "lca"})),
    ("tesouro", "Tesouro Direto", frozenset({"tesouro"})),
    ("fii", "FIIs", frozenset({"fii"})),
    ("stock", "Ações", frozenset({"stock"})),
    ("fund", "ETFs e BDRs", frozenset({"etf", "bdr"})),
)
HISTORY_FILTER = {
    "all": {"contribution", "redemption", "maturity", "deposit", "withdrawal", "adjustment"},
    "contribution": {"contribution"},
    "redemption": {"redemption", "maturity"},
    "cash": {"deposit", "withdrawal", "adjustment"},
}


def today_in_brazil() -> date:
    """Local day in São Paulo (the server may run in UTC, which is tomorrow at night)."""
    return datetime.now(TIMEZONE).date()


def _f(value: Decimal | None) -> float | None:
    """Decimal -> float for the JSON DTOs (None stays None)."""
    return float(value) if value is not None else None


class InvestmentService:
    """Portfolio use cases of the authenticated user."""

    def __init__(self, uow: UnitOfWork, user: UserORM, today: date | None = None) -> None:
        """Binds the service to the request's unit of work, the user and the local day."""
        self.uow = uow
        self.user = user
        self.repo = InvestmentRepository(uow.session)
        self.today = today or today_in_brazil()

    # ----- loading -----------------------------------------------------------------------

    async def _load(self) -> tuple[list[AssetData], list[CashData], dict[int, InvestmentAssetORM]]:
        """The user's assets (with movements) and cash, as engine dataclasses."""
        rows = await self.repo.list_assets(self.user.id)
        movements = await self.repo.list_movements(self.user.id)
        by_asset: dict[int, list[MovementData]] = {}
        for m in movements:
            by_asset.setdefault(m.asset_id, []).append(
                MovementData(
                    id=m.id,
                    kind=m.kind,
                    date=m.date,
                    amount=Decimal(m.amount),
                    quantity=Decimal(m.quantity) if m.quantity is not None else None,
                    unit_price=Decimal(m.unit_price) if m.unit_price is not None else None,
                    source=m.source,
                    automatic=bool(m.automatic),
                    closes=bool(m.closes),
                )
            )
        assets = [
            AssetData(
                id=row.id,
                kind=row.kind,
                name=row.name,
                ticker=row.ticker,
                bank_code=row.bank_code,
                indexer=row.indexer,
                rate=Decimal(row.rate) if row.rate is not None else None,
                maturity_date=row.maturity_date,
                movements=tuple(by_asset.get(row.id, [])),
            )
            for row in rows
        ]
        cash = [
            CashData(
                id=c.id, kind=c.kind, bank_code=c.bank_code, date=c.date, delta=Decimal(c.delta)
            )
            for c in await self.repo.list_cash(self.user.id)
        ]
        return assets, cash, {row.id: row for row in rows}

    async def _market(self, assets: list[AssetData], cash: list[CashData]) -> MarketData:
        """Quotes and indexes needed to value these assets."""
        days = [m.date for a in assets for m in a.movements] + [c.date for c in cash]
        if not days:
            return MarketData(quotes={}, cdi=[], ipca={})
        first = min(days)
        symbols = {a.ticker for a in assets if a.kind in MARKET_KINDS and a.ticker}
        quotes = await self.repo.quotes(symbols)
        cdi = await self.repo.index_series("cdi", first)
        ipca_rows = await self.repo.index_series("ipca", first.replace(day=1))
        return MarketData(
            quotes=quotes,
            cdi=cdi,
            ipca={f"{d.year:04d}-{d.month:02d}": value for d, value in ipca_rows},
        )

    def _bank_name(self, names: dict[str, str], code: str) -> str:
        """Name of the user's bank, or a neutral label."""
        return names.get(code) or f"Banco {code}"

    # ----- rules -------------------------------------------------------------------------

    def _check_date(self, day: date) -> None:
        if day > self.today:
            raise ValidationError(FUTURE_DATE)

    def _require_cash(
        self,
        bank_code: str,
        amount: Decimal,
        assets: list[AssetData],
        cash: list[CashData],
        names: dict[str, str],
    ) -> None:
        if amount > cash_balance(bank_code, self.today, assets, cash) + EPSILON:
            raise ValidationError(f"Caixa insuficiente em {self._bank_name(names, bank_code)}")

    async def settle_maturities(self) -> None:
        """Posts the due maturity redemptions (the market data job calls it for every user)."""
        await self._settle()

    def _request_market_update(self) -> None:
        """After the write commits, the market data job fills what the new dates need (indexes
        back to a backdated purchase, quotes of a new ticker)."""
        # Imported here: the job module imports this service to settle maturities.
        from app.services.market_data_job import trigger_market_update

        self.uow.after_commit(trigger_market_update)

    async def _settle(self) -> None:
        """Posts the due maturity redemptions of the user's assets (net of estimated income tax)."""
        assets, cash, _ = await self._load()
        market = await self._market(assets, cash)
        for asset in assets:
            due = maturity_redemption(asset, market, as_of=self.today)
            if due is None:
                continue
            await self.repo.add(
                InvestmentMovementORM(
                    user_id=self.user.id,
                    asset_id=asset.id,
                    kind="redemption",
                    automatic=True,
                    closes=True,
                    date=due.date,
                    amount=due.amount,
                )
            )

    # ----- DTO builders ------------------------------------------------------------------

    def _asset_response(
        self, asset: AssetData, market: MarketData, names: dict[str, str]
    ) -> AssetResponse:
        market_kind = asset.kind in MARKET_KINDS
        quantity, average = position(asset.movements)
        closed = closed_at(asset)
        base = {
            "id": asset.id,
            "kind": asset.kind,
            "name": asset.name,
            "ticker": asset.ticker,
            "bank_code": asset.bank_code,
            "bank_name": self._bank_name(names, asset.bank_code),
            "indexer": asset.indexer,
            "rate": _f(asset.rate),
            "maturity_date": asset.maturity_date,
            "currency": "BRL",
            "average_price": float(money(average)) if market_kind else None,
        }
        if closed is not None:
            result = realized(asset, market)
            return AssetResponse(
                **base,
                quantity=0.0 if market_kind else None,
                last_price=None,
                invested=0.0,
                gross=0.0,
                net_estimated=0.0,
                gain=float(result.gain),
                gain_percent=float(result.gain_percent),
                quote_date=closed,
                quote_stale=False,
                status="closed",
                closed_at=closed,
                realized=RealizedResponse(
                    contributed=float(result.contributed),
                    returned=float(result.returned),
                    gain=float(result.gain),
                    gain_percent=float(result.gain_percent),
                    tax=float(result.tax),
                    days_held=result.days_held,
                ),
            )
        value = value_at(asset, self.today, market)
        gain = value.gross - value.invested
        quote_date = value.quote_date or self.today
        return AssetResponse(
            **base,
            quantity=float(quantity) if market_kind else None,
            last_price=_f(value.price) if market_kind else None,
            invested=float(value.invested),
            gross=float(value.gross),
            net_estimated=float(value.gross - income_tax(asset, gain, self.today)),
            gain=float(money(gain)),
            gain_percent=float(money(gain / value.invested * HUNDRED))
            if value.invested > 0
            else 0.0,
            # A stale quote: the source did not answer for days (fixed income without CDI data too).
            quote_date=quote_date,
            quote_stale=value.quote_date is not None and (self.today - value.quote_date).days > 3,
            status="active",
            closed_at=None,
            realized=None,
        )

    def _detail(
        self, asset: AssetData, market: MarketData, names: dict[str, str]
    ) -> AssetDetailResponse:
        movements = sorted(asset.movements, key=lambda m: (m.date, m.id), reverse=True)
        return AssetDetailResponse(
            asset=self._asset_response(asset, market, names),
            movements=[
                MovementResponse(
                    id=m.id,
                    kind=m.kind,
                    source=m.source,
                    automatic=m.automatic,
                    closes=m.closes,
                    date=m.date,
                    quantity=_f(m.quantity),
                    unit_price=_f(m.unit_price),
                    amount=float(m.amount),
                )
                for m in movements
            ],
        )

    async def _detail_of(self, asset_id: int) -> AssetDetailResponse:
        assets, cash, _ = await self._load()
        asset = next((a for a in assets if a.id == asset_id), None)
        if asset is None:
            raise NotFoundError(NOT_FOUND)
        market = await self._market(assets, cash)
        return self._detail(asset, market, await self.repo.bank_names(self.user.id))

    # ----- reads -------------------------------------------------------------------------

    async def overview(self, institution: str | None, period: str) -> PortfolioOverviewResponse:
        """KPIs, cash, allocation, chart series, active and closed assets (one call per screen)."""
        assets, cash, _ = await self._load()
        market = await self._market(assets, cash)
        names = await self.repo.bank_names(self.user.id)

        def in_scope(code: str) -> bool:
            return institution is None or code == institution

        banks = sorted({a.bank_code for a in assets} | {c.bank_code for c in cash})
        responses = {a.id: self._asset_response(a, market, names) for a in assets}
        active = [a for a in assets if responses[a.id].status == "active"]
        cash_now = {code: cash_balance(code, self.today, assets, cash) for code in banks}

        institutions = [
            InstitutionTotal(
                bank_code=code,
                bank_name=self._bank_name(names, code),
                gross=float(
                    money(
                        sum(
                            (
                                Decimal(str(responses[a.id].gross))
                                for a in active
                                if a.bank_code == code
                            ),
                            ZERO,
                        )
                        + cash_now[code]
                    )
                ),
            )
            for code in banks
        ]
        visible = [a for a in active if in_scope(a.bank_code)]
        scoped_banks = [code for code in banks if in_scope(code)]
        applied = money(sum((Decimal(str(responses[a.id].gross)) for a in visible), ZERO))
        cash_total = money(sum((cash_now[code] for code in scoped_banks), ZERO))
        invested = money(
            sum((external_money(code, self.today, assets, cash) for code in scoped_banks), ZERO)
        )
        gross = applied + cash_total
        gain = gross - invested
        fixed = money(
            sum(
                (
                    Decimal(str(responses[a.id].gross))
                    for a in visible
                    if a.kind in FIXED_INCOME_KINDS
                ),
                ZERO,
            )
        )
        allocation = []
        for group, label, kinds in ALLOCATION_GROUPS:
            value = money(
                sum((Decimal(str(responses[a.id].gross)) for a in visible if a.kind in kinds), ZERO)
            )
            if value > 0:
                share = money(value / applied * HUNDRED) if applied > 0 else ZERO
                allocation.append(
                    AllocationRow(group=group, label=label, value=float(value), share=float(share))
                )
        allocation.sort(key=lambda row: row.value, reverse=True)

        net = sum((Decimal(str(responses[a.id].net_estimated)) for a in visible), ZERO) + cash_total
        return PortfolioOverviewResponse(
            as_of=self.today,
            period=period,
            institution=institution,
            institutions=institutions,
            totals=PortfolioTotals(
                invested=float(invested),
                gross=float(gross),
                applied=float(applied),
                cash=float(cash_total),
                net_estimated=float(money(net)),
                gain=float(money(gain)),
                gain_percent=float(money(gain / invested * HUNDRED)) if invested > 0 else 0.0,
                fixed_income=float(fixed),
                variable_income=float(applied - fixed),
            ),
            cash=CashResponse(
                total=float(cash_total),
                by_bank=sorted(
                    (
                        CashBank(
                            bank_code=code,
                            bank_name=self._bank_name(names, code),
                            amount=float(cash_now[code]),
                        )
                        for code in scoped_banks
                        if abs(cash_now[code]) > EPSILON
                    ),
                    key=lambda row: row.amount,
                    reverse=True,
                ),
            ),
            allocation=allocation,
            series=self._series(assets, cash, market, scoped_banks, in_scope, period),
            assets=sorted(
                (responses[a.id] for a in visible),
                key=lambda r: (r.kind not in FIXED_INCOME_KINDS, -r.gross),
            ),
            closed_assets=sorted(
                (
                    responses[a.id]
                    for a in assets
                    if responses[a.id].status == "closed" and in_scope(a.bank_code)
                ),
                key=lambda r: r.closed_at or date.min,
                reverse=True,
            ),
        )

    def _series(self, assets, cash, market, scoped_banks, in_scope, period) -> list[SeriesPoint]:
        """Daily (or weekly for long spans) patrimônio and new money of the filter."""
        chosen = [a for a in assets if in_scope(a.bank_code)]
        days = [m.date for a in chosen for m in a.movements] + [
            c.date for c in cash if in_scope(c.bank_code)
        ]
        if not days:
            return []
        first = min(days)
        start = (
            first
            if period == "all"
            else max(first, self.today - relativedelta(months=PERIOD_MONTHS[period]))
        )
        step = 1 if (self.today - start).days <= DAILY_SERIES_MAX_DAYS else WEEKLY_STEP_DAYS
        points: list[date] = []
        day = start
        while day < self.today:
            points.append(day)
            day += timedelta(days=step)
        points.append(self.today)
        series = []
        for day in points:
            positions = sum((value_at(a, day, market).gross for a in chosen), ZERO)
            parked = sum((cash_balance(code, day, assets, cash) for code in scoped_banks), ZERO)
            new_money = sum(
                (external_money(code, day, assets, cash) for code in scoped_banks), ZERO
            )
            series.append(
                SeriesPoint(
                    date=day,
                    invested=float(money(new_money)),
                    gross=float(money(positions + parked)),
                )
            )
        return series

    async def asset_detail(self, asset_id: int) -> AssetDetailResponse:
        """One asset with its movements, newest first."""
        return await self._detail_of(asset_id)

    async def history(
        self, institution: str | None, kind: str, period: str, *, cursor: str | None, limit: int
    ) -> MovementHistoryResponse:
        """Every contribution, redemption (also at maturity) and cash movement, newest first."""
        assets, cash, _ = await self._load()
        names = await self.repo.bank_names(self.user.id)
        since = (
            date.min
            if period == "all"
            else self.today - relativedelta(months=PERIOD_MONTHS[period])
        )
        rows: list[HistoryItem] = []
        for a in assets:
            for m in a.movements:
                rows.append(
                    HistoryItem(
                        key=f"a-{m.id}",
                        kind="maturity" if m.automatic else m.kind,
                        date=m.date,
                        amount=float(m.amount),
                        quantity=_f(m.quantity),
                        unit_price=_f(m.unit_price),
                        source=m.source,
                        asset_id=a.id,
                        asset_name=a.name,
                        asset_kind=a.kind,
                        ticker=a.ticker,
                        bank_code=a.bank_code,
                        bank_name=self._bank_name(names, a.bank_code),
                    )
                )
        for c in cash:
            rows.append(
                HistoryItem(
                    key=f"c-{c.id}",
                    kind=c.kind,
                    date=c.date,
                    amount=float(abs(c.delta)),
                    quantity=None,
                    unit_price=None,
                    source=None,
                    asset_id=None,
                    asset_name=None,
                    asset_kind=None,
                    ticker=None,
                    bank_code=c.bank_code,
                    bank_name=self._bank_name(names, c.bank_code),
                )
            )
        wanted = HISTORY_FILTER[kind]
        rows = [
            r
            for r in rows
            if r.kind in wanted
            and r.date >= since
            and (institution is None or r.bank_code == institution)
        ]
        # Total order: newest first, then cash before asset lines, then newest id.
        rows.sort(key=lambda r: (r.date, r.key[0] == "c", int(r.key[2:])), reverse=True)

        contributed = sum((Decimal(str(r.amount)) for r in rows if r.kind == "contribution"), ZERO)
        redeemed = sum(
            (Decimal(str(r.amount)) for r in rows if r.kind in ("redemption", "maturity")), ZERO
        )
        monthly: dict[str, list[Decimal]] = {}
        first_month = (
            since if period != "all" else min((r.date for r in rows), default=self.today)
        ).replace(day=1)
        month = first_month
        while month <= self.today:
            monthly[f"{month.year:04d}-{month.month:02d}"] = [ZERO, ZERO]
            month += relativedelta(months=1)
        for r in rows:
            bucket = monthly.setdefault(f"{r.date.year:04d}-{r.date.month:02d}", [ZERO, ZERO])
            if r.kind == "contribution":
                bucket[0] += Decimal(str(r.amount))
            elif r.kind in ("redemption", "maturity"):
                bucket[1] += Decimal(str(r.amount))

        size = max(1, min(limit, HISTORY_MAX_LIMIT))
        start = int(cursor) if cursor and cursor.isdigit() else 0
        end = start + size
        return MovementHistoryResponse(
            items=rows[start:end],
            totals=HistoryTotals(
                contributed=float(money(contributed)),
                redeemed=float(money(redeemed)),
                net=float(money(contributed - redeemed)),
                count=len(rows),
            ),
            monthly=[
                MonthlyTotal(month=key, contributed=float(money(v[0])), redeemed=float(money(v[1])))
                for key, v in sorted(monthly.items())
            ],
            total=len(rows),
            limit=size,
            has_more=end < len(rows),
            next_cursor=str(end) if end < len(rows) else None,
        )

    async def lookup(self, kind: str, text: str) -> list[LookupItem]:
        """B3 tickers (any market kind but Tesouro) or Tesouro titles for the new-asset form."""
        kinds = {"tesouro"} if kind == "tesouro" else {"stock", "fii", "etf", "bdr"}
        rows = await self.repo.catalog_search(kinds, text.strip())
        return [
            LookupItem(
                ticker=row.symbol, name=row.name, kind=row.kind, last_price=float(row.last_price)
            )
            for row in rows
        ]

    # ----- writes ------------------------------------------------------------------------

    async def create_asset(self, payload: AssetCreate) -> AssetDetailResponse:
        """New asset with its first contribution; a Tesouro title copies its maturity from the catalog."""
        first = payload.first_movement
        self._check_date(first.date)
        maturity = payload.maturity_date
        if payload.kind == "tesouro" and payload.ticker:
            entry = await self.repo.catalog_entry(payload.ticker)
            maturity = entry.maturity_date if entry else maturity
        if first.source == "cash":
            assets, cash, _ = await self._load()
            self._require_cash(
                payload.bank_code,
                self._total(first),
                assets,
                cash,
                await self.repo.bank_names(self.user.id),
            )
        asset = InvestmentAssetORM(
            user_id=self.user.id,
            kind=payload.kind,
            name=payload.name.strip(),
            ticker=payload.ticker,
            bank_code=payload.bank_code,
            indexer=payload.indexer if payload.kind in INDEXED_KINDS else None,
            rate=payload.rate if payload.kind in INDEXED_KINDS else None,
            maturity_date=maturity,
        )
        await self.repo.add(asset)
        await self.repo.add(self._movement_row(asset.id, first, closes=False))
        self._request_market_update()
        await self._settle()
        return await self._detail_of(asset.id)

    async def update_asset(self, asset_id: int, payload: AssetUpdate) -> AssetDetailResponse:
        """Edits institution, name and (CDB/LCI/LCA) indexer, rate and maturity."""
        row = await self.repo.get_asset(self.user.id, asset_id)
        if row is None:
            raise NotFoundError(NOT_FOUND)
        row.bank_code = payload.bank_code
        row.name = payload.name.strip()
        if row.kind in INDEXED_KINDS:
            if payload.indexer is None or payload.rate is None or payload.maturity_date is None:
                raise ValidationError("Informe indexador, taxa e vencimento")
            row.indexer, row.rate, row.maturity_date = (
                payload.indexer,
                payload.rate,
                payload.maturity_date,
            )
        await self.uow.session.flush()
        await self._settle()
        return await self._detail_of(asset_id)

    async def delete_asset(self, asset_id: int) -> None:
        """Deletes one of the user's assets and its movements."""
        row = await self.repo.get_asset(self.user.id, asset_id)
        if row is None:
            raise NotFoundError(NOT_FOUND)
        await self.repo.delete_asset(row)

    @staticmethod
    def _total(movement: MovementCreate) -> Decimal:
        """Money moved: the amount, or units x unit price."""
        if movement.amount is not None:
            return movement.amount
        return money((movement.quantity or ZERO) * (movement.unit_price or ZERO))

    def _movement_row(
        self, asset_id: int, movement: MovementCreate, *, closes: bool
    ) -> InvestmentMovementORM:
        return InvestmentMovementORM(
            user_id=self.user.id,
            asset_id=asset_id,
            kind=movement.kind,
            source=movement.source if movement.kind == "contribution" else None,
            automatic=False,
            closes=closes,
            date=movement.date,
            quantity=movement.quantity,
            unit_price=movement.unit_price,
            amount=self._total(movement),
        )

    async def add_movement(self, asset_id: int, payload: MovementCreate) -> AssetDetailResponse:
        """Contribution or redemption of an active asset, within the cash, units and value available."""
        self._check_date(payload.date)
        assets, cash, _ = await self._load()
        asset = next((a for a in assets if a.id == asset_id), None)
        if asset is None:
            raise NotFoundError(NOT_FOUND)
        if closed_at(asset) is not None:
            raise ValidationError(CLOSED)
        market_kind = asset.kind in MARKET_KINDS
        if market_kind and payload.quantity is None:
            raise ValidationError("Informe quantidade e preço")
        if not market_kind and payload.amount is None:
            raise ValidationError("Informe o valor")
        names = await self.repo.bank_names(self.user.id)
        if payload.kind == "contribution" and payload.source == "cash":
            self._require_cash(asset.bank_code, self._total(payload), assets, cash, names)
        if payload.kind == "redemption":
            if market_kind:
                held, _ = position(asset.movements)
                if payload.quantity > held + EPSILON:
                    raise ValidationError(f"Você só tem {held.normalize():f} unidades")
            else:
                gross = value_at(asset, self.today, await self._market(assets, cash)).gross
                if self._total(payload) > gross + EPSILON:
                    raise ValidationError("O valor passa do saldo atual")
        closes = payload.kind == "redemption" and payload.redeem_all
        await self.repo.add(self._movement_row(asset_id, payload, closes=closes))
        self._request_market_update()
        await self._settle()
        return await self._detail_of(asset_id)

    async def update_maturity_amount(
        self, asset_id: int, movement_id: int, amount: Decimal
    ) -> AssetDetailResponse:
        """Edits the amount of the automatic maturity redemption (what really reached the account)."""
        movement = await self.repo.get_movement(self.user.id, asset_id, movement_id)
        if movement is None:
            raise NotFoundError(MOVEMENT_NOT_FOUND)
        if not movement.automatic:
            raise ValidationError("Só o resgate do vencimento pode ser editado")
        movement.amount = amount
        await self.uow.session.flush()
        return await self._detail_of(asset_id)

    async def delete_movement(self, asset_id: int, movement_id: int) -> AssetDetailResponse:
        """Deletes one movement (an asset keeps at least one; delete the asset instead)."""
        movement = await self.repo.get_movement(self.user.id, asset_id, movement_id)
        if movement is None:
            raise NotFoundError(MOVEMENT_NOT_FOUND)
        assets, _, _ = await self._load()
        asset = next(a for a in assets if a.id == asset_id)
        if len(asset.movements) <= 1:
            raise ValidationError("Este é o único movimento: exclua o investimento")
        await self.repo.delete_movement(movement)
        await self._settle()
        return await self._detail_of(asset_id)

    async def add_cash_movement(self, payload: CashMovementCreate) -> CashResponse:
        """Deposit, withdrawal (within the cash) or adjustment (stores the difference to the balance)."""
        self._check_date(payload.date)
        assets, cash, _ = await self._load()
        names = await self.repo.bank_names(self.user.id)
        balance = cash_balance(payload.bank_code, self.today, assets, cash)
        if payload.kind == "withdrawal":
            self._require_cash(payload.bank_code, payload.amount, assets, cash, names)
            delta = -payload.amount
        elif payload.kind == "deposit":
            delta = payload.amount
        else:
            delta = payload.amount - balance
        await self.repo.add(
            InvestmentCashMovementORM(
                user_id=self.user.id,
                bank_code=payload.bank_code,
                kind=payload.kind,
                date=payload.date,
                delta=delta,
            )
        )
        self._request_market_update()
        assets, cash, _ = await self._load()
        return self._cash_response(assets, cash, names)

    def _cash_response(
        self, assets: list[AssetData], cash: list[CashData], names: dict[str, str]
    ) -> CashResponse:
        """Current cash of every institution (non-zero ones), largest first."""
        banks = sorted({a.bank_code for a in assets} | {c.bank_code for c in cash})
        balances = {code: cash_balance(code, self.today, assets, cash) for code in banks}
        return CashResponse(
            total=float(money(sum(balances.values(), ZERO))),
            by_bank=sorted(
                (
                    CashBank(
                        bank_code=code, bank_name=self._bank_name(names, code), amount=float(amount)
                    )
                    for code, amount in balances.items()
                    if abs(amount) > EPSILON
                ),
                key=lambda row: row.amount,
                reverse=True,
            ),
        )
