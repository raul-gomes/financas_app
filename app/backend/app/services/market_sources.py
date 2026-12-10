"""Public market sources of the investments job (no key needed).

- **Banco Central, SGS**: ``GET /dados/serie/bcdata.sgs.{code}/dados?formato=json&dataInicial=&dataFinal=``
  (dates ``dd/mm/aaaa``; values are strings with a dot). Series 12 = CDI (% a day, one row per
  business day), 433 = IPCA (% a month, dated the first of the month). One call covers at most
  ``BCB_MAX_WINDOW_YEARS`` years, so longer ranges are split. A 404 means "no data in the range".
- **Tesouro Transparente**: the daily CSV of Tesouro Direto prices and rates (``;`` separated,
  decimal comma, dates ``dd/mm/aaaa``, the whole history in one file). The position of a title
  is valued at the selling unit price (``PU Venda Manha``: what the Tesouro pays on redemption).

Errors become :class:`MarketSourceError`; the job logs them per source and keeps going.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

import httpx

from app.core.errors import UpstreamError

BCB_BASE_URL = "https://api.bcb.gov.br"
BCB_SERIES_PATH = "/dados/serie/bcdata.sgs.{code}/dados"
BCB_MAX_WINDOW_YEARS = 10
CDI_SERIES = 12
IPCA_SERIES = 433

TESOURO_CSV_URL = (
    "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/"
    "resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv"
)
TESOURO_COLUMNS = ("Tipo Titulo", "Data Vencimento", "Data Base", "PU Venda Manha")

#: Tesouro title family -> symbol prefix (symbol = prefix + maturity year, e.g. IPCA2035).
TESOURO_PREFIXES = {
    "Tesouro Selic": "SELIC",
    "Tesouro Prefixado": "PREFIXADO",
    "Tesouro Prefixado com Juros Semestrais": "PREFIXADOJ",
    "Tesouro IPCA+": "IPCA",
    "Tesouro IPCA+ com Juros Semestrais": "IPCAJ",
    "Tesouro IGPM+ com Juros Semestrais": "IGPMJ",
    "Tesouro Renda+ Aposentadoria Extra": "RENDA",
    "Tesouro Educa+": "EDUCA",
}

TIMEOUT_SECONDS = 60
BR_DATE = "%d/%m/%Y"


class MarketSourceError(UpstreamError):
    """A public market source failed or answered something unreadable."""

    default_message = "Fonte de dados de mercado indisponível"


@dataclass(frozen=True)
class TesouroPrice:
    """Selling unit price of one Tesouro title on one day."""

    symbol: str
    name: str
    maturity_date: date
    date: date
    price: Decimal


def tesouro_symbol(title: str, maturity: date) -> str | None:
    """Symbol of a Tesouro title (family prefix + maturity year); None for an unknown family."""
    prefix = TESOURO_PREFIXES.get(title.strip())
    return f"{prefix}{maturity.year}" if prefix else None


def _br_date(text: str) -> date | None:
    """dd/mm/aaaa -> date; None when malformed."""
    try:
        return datetime.strptime(text.strip(), BR_DATE).date()
    except ValueError:
        return None


def _br_decimal(text: str) -> Decimal | None:
    """Brazilian number (decimal comma) -> Decimal; None when empty or malformed."""
    cleaned = text.strip().replace(".", "").replace(",", ".")
    if not cleaned:
        return None
    try:
        return Decimal(cleaned)
    except InvalidOperation:
        return None


def _windows(start: date, end: date) -> list[tuple[date, date]]:
    """[start, end] split into calendar windows of at most BCB_MAX_WINDOW_YEARS years."""
    windows = []
    cursor = start
    while cursor <= end:
        window_end = min(date(cursor.year + BCB_MAX_WINDOW_YEARS - 1, 12, 31), end)
        windows.append((cursor, window_end))
        cursor = date(window_end.year + 1, 1, 1)
    return windows


class BcbClient:
    """Banco Central SGS series; use as ``async with BcbClient() as bcb``."""

    def __init__(
        self, *, base_url: str = BCB_BASE_URL, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        """``transport`` is injected in tests (httpx.MockTransport)."""
        self._http = httpx.AsyncClient(
            base_url=base_url,
            timeout=TIMEOUT_SECONDS,
            transport=transport,
            headers={"Accept": "application/json"},
        )

    async def __aenter__(self) -> BcbClient:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self._http.aclose()

    async def series(self, code: int, start: date, end: date) -> list[tuple[date, Decimal]]:
        """(day, value) of series ``code`` between ``start`` and ``end`` (inclusive), oldest first."""
        rows: list[tuple[date, Decimal]] = []
        for window_start, window_end in _windows(start, end):
            rows.extend(await self._window(code, window_start, window_end))
        return rows

    async def _window(self, code: int, start: date, end: date) -> list[tuple[date, Decimal]]:
        params = {
            "formato": "json",
            "dataInicial": start.strftime(BR_DATE),
            "dataFinal": end.strftime(BR_DATE),
        }
        try:
            response = await self._http.get(BCB_SERIES_PATH.format(code=code), params=params)
        except httpx.HTTPError as exc:
            raise MarketSourceError(f"BCB série {code} fora do ar") from exc
        if response.status_code == httpx.codes.NOT_FOUND:
            return []
        if response.status_code != httpx.codes.OK:
            raise MarketSourceError(f"BCB série {code} respondeu {response.status_code}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise MarketSourceError(f"BCB série {code} respondeu algo ilegível") from exc
        if not isinstance(payload, list):
            raise MarketSourceError(f"BCB série {code} respondeu algo ilegível")
        rows = []
        for item in payload:
            if not isinstance(item, dict):
                continue
            day = _br_date(str(item.get("data") or ""))
            try:
                value = Decimal(str(item.get("valor")))
            except InvalidOperation:
                continue
            if day is not None and value.is_finite():
                rows.append((day, value))
        return rows


class TesouroClient:
    """Tesouro Direto daily prices; use as ``async with TesouroClient() as tesouro``."""

    def __init__(
        self, *, url: str = TESOURO_CSV_URL, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        """``transport`` is injected in tests (httpx.MockTransport)."""
        self._url = url
        self._http = httpx.AsyncClient(
            timeout=TIMEOUT_SECONDS, transport=transport, follow_redirects=True
        )

    async def __aenter__(self) -> TesouroClient:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self._http.aclose()

    async def prices(self) -> list[TesouroPrice]:
        """Every row of the CSV with a known title family and a valid selling price."""
        try:
            response = await self._http.get(self._url)
        except httpx.HTTPError as exc:
            raise MarketSourceError("CSV do Tesouro fora do ar") from exc
        if response.status_code != httpx.codes.OK:
            raise MarketSourceError(f"CSV do Tesouro respondeu {response.status_code}")
        reader = csv.DictReader(
            io.StringIO(response.content.decode("utf-8-sig", "replace")), delimiter=";"
        )
        if not reader.fieldnames or not set(TESOURO_COLUMNS) <= set(reader.fieldnames):
            raise MarketSourceError("CSV do Tesouro mudou de formato")
        prices = []
        for row in reader:
            title = (row.get("Tipo Titulo") or "").strip()
            maturity = _br_date(row.get("Data Vencimento") or "")
            day = _br_date(row.get("Data Base") or "")
            price = _br_decimal(row.get("PU Venda Manha") or "")
            if maturity is None or day is None or price is None or price <= 0:
                continue
            symbol = tesouro_symbol(title, maturity)
            if symbol is None:
                continue
            prices.append(
                TesouroPrice(
                    symbol=symbol,
                    name=f"{title} {maturity.year}",
                    maturity_date=maturity,
                    date=day,
                    price=price,
                )
            )
        return prices
