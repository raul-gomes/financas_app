"""brapi.dev clients: B3 catalog and quotes for the investments midnight job.

The catalog (``GET /api/quote/list``, :class:`BrapiCatalogClient`) needs no token and brings
every listed stock, unit, FII, ETF and BDR with its last price: the job uses it for the
new-asset lookup and for the prices of the tickers in the portfolios.

Operation: ``GET /api/v2/stocks/quote?symbols=A,B`` (stocks, FIIs, ETFs, BDRs), authenticated
with ``Authorization: Bearer <BRAPI_TOKEN>``. The token comes from the environment (EnvVault);
it is never logged nor put in an error message.

The plan limits the tickers per call (free plan: 1, so ``BRAPI_MAX_SYMBOLS`` defaults to 1) and
the calls per month (free plan: 1,000). Errors:

- 401 (token missing/invalid) and 403 (plan without this data): stop the run (nothing else works).
- 404: none of the batch's tickers has a quote; the batch yields nothing.
- 429: wait ``Retry-After`` seconds (capped) and try the batch once more, then give up.

Every field of ``data`` is read as nullable even where the OpenAPI marks it required.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo

import httpx

from app.core.errors import UpstreamError

BASE_URL = "https://brapi.dev"
QUOTE_PATH = "/api/v2/stocks/quote"
#: Every listed asset with its last price, no token needed (up to 2,000 rows without ``limit``).
CATALOG_PATH = "/api/quote/list"
#: brapi ``subType`` -> asset kind of the portfolio (other sub types are not in the v1).
CATALOG_KINDS = {"stock": "stock", "unit": "stock", "fii": "fii", "etf": "etf", "bdr": "bdr"}
TIMEOUT_SECONDS = 20
#: Longest wait honoured from a 429 Retry-After, so the nightly job never hangs.
MAX_RETRY_AFTER_SECONDS = 60.0
DEFAULT_RETRY_AFTER_SECONDS = 5.0
MARKET_TIMEZONE = ZoneInfo("America/Sao_Paulo")


class BrapiError(UpstreamError):
    """brapi did not give the quotes (502 if it ever reaches a route)."""

    default_message = "Cotações indisponíveis no momento"


class BrapiAuthError(BrapiError):
    """401: BRAPI_TOKEN missing or invalid."""

    default_message = "Token da brapi ausente ou inválido"


class BrapiPlanError(BrapiError):
    """403: the brapi plan does not include this data."""

    default_message = "O plano da brapi não inclui estes dados"


class BrapiRateLimitError(BrapiError):
    """429 again after waiting Retry-After: monthly quota or concurrency limit used up."""

    default_message = "Limite de consultas da brapi atingido"


@dataclass(frozen=True)
class BrapiQuote:
    """One ticker's last price (None when brapi sent no price)."""

    requested_symbol: str
    symbol: str
    changed: bool  # old ticker answered with the current one
    price: Decimal | None
    quote_date: date | None  # market day of the price, in São Paulo
    name: str | None


def _decimal(value: object) -> Decimal | None:
    """A JSON number as Decimal (via str, so 38.12 stays 38.12); None for null/garbage."""
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _market_day(value: object) -> date | None:
    """ISO 8601 timestamp -> São Paulo calendar day; None when missing or malformed."""
    if not isinstance(value, str) or not value:
        return None
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment.astimezone(MARKET_TIMEZONE).date() if moment.tzinfo else moment.date()


def _retry_after(response: httpx.Response) -> float:
    """Seconds asked by Retry-After (capped); a default when absent or not a number."""
    try:
        seconds = float(response.headers.get("Retry-After", DEFAULT_RETRY_AFTER_SECONDS))
    except ValueError:
        seconds = DEFAULT_RETRY_AFTER_SECONDS
    return max(0.0, min(seconds, MAX_RETRY_AFTER_SECONDS))


class BrapiClient:
    """Async client; use as ``async with BrapiClient(token) as client``."""

    def __init__(
        self,
        token: str,
        *,
        max_symbols_per_request: int = 1,
        base_url: str = BASE_URL,
        transport: httpx.AsyncBaseTransport | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        """
        Args:
            token: BRAPI_TOKEN (required; brapi answers 401 without it for most tickers).
            max_symbols_per_request: tickers per call allowed by the plan.
            transport: injected in tests (httpx.MockTransport).
            sleep: injected in tests to observe the Retry-After waits.
        """
        if not token:
            raise BrapiAuthError()
        self._batch = max(1, max_symbols_per_request)
        self._sleep = sleep
        self._http = httpx.AsyncClient(
            base_url=base_url,
            timeout=TIMEOUT_SECONDS,
            transport=transport,
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        )

    async def __aenter__(self) -> BrapiClient:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self._http.aclose()

    async def quotes(self, symbols: list[str]) -> list[BrapiQuote]:
        """Last price of each ticker (upper-cased, duplicates removed), in request order."""
        unique = list(dict.fromkeys(s.strip().upper() for s in symbols if s.strip()))
        result: list[BrapiQuote] = []
        for start in range(0, len(unique), self._batch):
            result.extend(await self._fetch(unique[start : start + self._batch]))
        return result

    async def _fetch(self, batch: list[str]) -> list[BrapiQuote]:
        """One call; a 429 is retried once after Retry-After."""
        response = await self._get(batch)
        if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
            await self._sleep(_retry_after(response))
            response = await self._get(batch)
            if response.status_code == httpx.codes.TOO_MANY_REQUESTS:
                raise BrapiRateLimitError()
        if response.status_code == httpx.codes.UNAUTHORIZED:
            raise BrapiAuthError()
        if response.status_code == httpx.codes.FORBIDDEN:
            raise BrapiPlanError()
        if response.status_code == httpx.codes.NOT_FOUND:
            return []
        if response.status_code != httpx.codes.OK:
            raise BrapiError()
        try:
            payload = response.json()
        except ValueError as exc:
            raise BrapiError() from exc
        return [
            self._parse(item) for item in (payload.get("results") or []) if isinstance(item, dict)
        ]

    async def _get(self, batch: list[str]) -> httpx.Response:
        try:
            return await self._http.get(QUOTE_PATH, params={"symbols": ",".join(batch)})
        except httpx.HTTPError as exc:
            raise BrapiError() from exc

    @staticmethod
    def _parse(item: dict) -> BrapiQuote:
        data = item.get("data") if isinstance(item.get("data"), dict) else {}
        symbol = str(item.get("symbol") or item.get("requestedSymbol") or "").upper()
        return BrapiQuote(
            requested_symbol=str(item.get("requestedSymbol") or symbol).upper(),
            symbol=symbol,
            changed=bool(item.get("changed")),
            price=_decimal(data.get("regularMarketPrice")),
            quote_date=_market_day(data.get("regularMarketTime")),
            name=data.get("longName") or data.get("shortName") or None,
        )


@dataclass(frozen=True)
class BrapiCatalogItem:
    """One listed asset of the catalog (``close`` is None when brapi sent no price)."""

    symbol: str
    name: str
    kind: str
    close: Decimal | None


class BrapiCatalogClient:
    """Catalog of listed assets (no token); use as ``async with BrapiCatalogClient() as c``."""

    def __init__(
        self, *, base_url: str = BASE_URL, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        """``transport`` is injected in tests (httpx.MockTransport)."""
        self._http = httpx.AsyncClient(
            base_url=base_url,
            timeout=TIMEOUT_SECONDS,
            transport=transport,
            headers={"Accept": "application/json"},
        )

    async def __aenter__(self) -> BrapiCatalogClient:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self._http.aclose()

    async def catalog(self) -> list[BrapiCatalogItem]:
        """Stocks, units, FIIs, ETFs and BDRs listed today, in brapi's order (by volume)."""
        try:
            response = await self._http.get(CATALOG_PATH)
        except httpx.HTTPError as exc:
            raise BrapiError() from exc
        if response.status_code != httpx.codes.OK:
            raise BrapiError()
        try:
            stocks = response.json().get("stocks")
        except (ValueError, AttributeError) as exc:
            raise BrapiError() from exc
        if not isinstance(stocks, list):
            raise BrapiError()
        items = []
        for row in stocks:
            if not isinstance(row, dict):
                continue
            symbol = str(row.get("stock") or "").strip().upper()
            kind = CATALOG_KINDS.get(str(row.get("subType") or ""))
            if not symbol or kind is None:
                continue
            items.append(
                BrapiCatalogItem(
                    symbol=symbol,
                    name=str(row.get("name") or symbol).strip(),
                    kind=kind,
                    close=_decimal(row.get("close")),
                )
            )
        return items
