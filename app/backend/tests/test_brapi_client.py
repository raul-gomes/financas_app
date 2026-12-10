"""brapi client: /api/v2/stocks/quote with Bearer auth, batching, errors, Retry-After and nulls."""

from datetime import date
from decimal import Decimal

import httpx
import pytest

from app.services.brapi_client import (
    BrapiAuthError,
    BrapiCatalogClient,
    BrapiClient,
    BrapiError,
    BrapiPlanError,
    BrapiRateLimitError,
)

TOKEN = "test-only-token"


def quote(
    symbol: str, price, time="2026-12-08T20:07:00.000Z", requested: str | None = None, changed=False
):
    return {
        "requestedSymbol": requested or symbol,
        "symbol": symbol,
        "changed": changed,
        "data": {
            "shortName": f"{symbol} PN",
            "longName": None,
            "currency": "BRL",
            "regularMarketPrice": price,
            "regularMarketTime": time,
            "marketCap": None,
        },
    }


def client_with(handler, max_symbols: int = 1, sleeps: list[float] | None = None) -> BrapiClient:
    async def fake_sleep(seconds: float) -> None:
        (sleeps if sleeps is not None else []).append(seconds)

    return BrapiClient(
        token=TOKEN,
        max_symbols_per_request=max_symbols,
        transport=httpx.MockTransport(handler),
        sleep=fake_sleep,
    )


@pytest.mark.asyncio
async def test_sends_the_bearer_token_and_batches_symbols_by_plan_limit():
    seen: list[tuple[str, str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.params["symbols"], request.headers.get("authorization")))
        symbols = request.url.params["symbols"].split(",")
        return httpx.Response(
            200, json={"results": [quote(s, 10.5) for s in symbols], "requestedAt": "x", "took": 1}
        )

    async with client_with(handler, max_symbols=2) as client:
        quotes = await client.quotes(["petr4", "VALE3", "ITUB4", "PETR4"])

    assert [s for s, _ in seen] == ["PETR4,VALE3", "ITUB4"]
    assert all(auth == f"Bearer {TOKEN}" for _, auth in seen)
    assert [q.symbol for q in quotes] == ["PETR4", "VALE3", "ITUB4"]
    assert quotes[0].price == Decimal("10.5")
    # 20:07 UTC on 8 Dec is 17:07 in São Paulo: still the 8th.
    assert quotes[0].quote_date == date(2026, 12, 8)
    assert quotes[0].name == "PETR4 PN"


@pytest.mark.asyncio
async def test_null_fields_and_renamed_tickers():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "results": [
                    quote("AXIA3", None, time=None, requested="ELET3", changed=True),
                    {"requestedSymbol": "X", "symbol": "X", "changed": False, "data": None},
                ],
                "requestedAt": "x",
                "took": 1,
            },
        )

    async with client_with(handler, max_symbols=5) as client:
        quotes = await client.quotes(["ELET3", "X"])

    renamed = quotes[0]
    assert (renamed.requested_symbol, renamed.symbol, renamed.changed) == ("ELET3", "AXIA3", True)
    assert renamed.price is None and renamed.quote_date is None
    assert quotes[1].price is None and quotes[1].name is None


@pytest.mark.asyncio
async def test_not_found_means_no_quote_for_that_batch():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params["symbols"] == "NOPE3":
            return httpx.Response(
                404, json={"error": True, "message": "Recurso não encontrado", "code": "NOT_FOUND"}
            )
        return httpx.Response(
            200, json={"results": [quote("PETR4", 38.1)], "requestedAt": "x", "took": 1}
        )

    async with client_with(handler) as client:
        quotes = await client.quotes(["NOPE3", "PETR4"])
    assert [q.symbol for q in quotes] == ["PETR4"]


@pytest.mark.asyncio
@pytest.mark.parametrize(("status", "error"), [(401, BrapiAuthError), (403, BrapiPlanError)])
async def test_auth_and_plan_errors_stop_the_run(status, error):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"error": True, "message": "x", "code": "X"})

    async with client_with(handler) as client:
        with pytest.raises(error):
            await client.quotes(["PETR4"])


@pytest.mark.asyncio
async def test_rate_limit_waits_retry_after_once_then_gives_up():
    calls = {"n": 0}
    sleeps: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(429, headers={"Retry-After": "7"}, json={"error": True})
        return httpx.Response(
            200, json={"results": [quote("PETR4", 38.1)], "requestedAt": "x", "took": 1}
        )

    async with client_with(handler, sleeps=sleeps) as client:
        assert [q.symbol for q in await client.quotes(["PETR4"])] == ["PETR4"]
    assert sleeps == [7.0]

    def always_limited(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, headers={"Retry-After": "99999"}, json={"error": True})

    capped: list[float] = []
    async with client_with(always_limited, sleeps=capped) as client:
        with pytest.raises(BrapiRateLimitError):
            await client.quotes(["PETR4"])
    assert capped == [60.0]  # Retry-After is capped so the nightly job never hangs


@pytest.mark.asyncio
async def test_the_token_never_appears_in_errors():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": True})

    async with client_with(handler) as client:
        with pytest.raises(BrapiAuthError) as info:
            await client.quotes(["PETR4"])
    assert TOKEN not in str(info.value)


def test_a_client_without_token_is_refused():
    with pytest.raises(BrapiAuthError):
        BrapiClient(token="")


# ----- catalog (GET /api/quote/list, no token) -------------------------------------------------


def catalog_with(handler) -> BrapiCatalogClient:
    return BrapiCatalogClient(transport=httpx.MockTransport(handler))


def listed(stock: str, close, sub_type: str | None, name: str = "Empresa") -> dict:
    return {"stock": stock, "name": name, "close": close, "type": "stock", "subType": sub_type}


@pytest.mark.asyncio
async def test_catalog_maps_sub_types_to_asset_kinds_and_sends_no_token():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/quote/list"
        assert "authorization" not in request.headers
        return httpx.Response(
            200,
            json={
                "indexes": [],
                "stocks": [
                    listed("PETR4", 41.18, "stock", "PETROBRAS"),
                    listed("TAEE11", 35.2, "unit"),
                    listed("HGLG11", 160.5, "fii"),
                    listed("BOVA11", 130, "etf"),
                    listed("AAPL34", 60.1, "bdr"),
                    listed("XPID11", 9.9, "fi-infra"),
                    listed("NULL3", None, "stock"),
                ],
            },
        )

    async with catalog_with(handler) as client:
        items = await client.catalog()

    assert [(i.symbol, i.kind, i.close) for i in items] == [
        ("PETR4", "stock", Decimal("41.18")),
        ("TAEE11", "stock", Decimal("35.2")),
        ("HGLG11", "fii", Decimal("160.5")),
        ("BOVA11", "etf", Decimal("130")),
        ("AAPL34", "bdr", Decimal("60.1")),
        ("NULL3", "stock", None),
    ]
    assert items[0].name == "PETROBRAS"


@pytest.mark.asyncio
async def test_catalog_errors_raise_brapi_error():
    async with catalog_with(lambda request: httpx.Response(500)) as client:
        with pytest.raises(BrapiError):
            await client.catalog()
    async with catalog_with(lambda request: httpx.Response(200, json={"stocks": "x"})) as client:
        with pytest.raises(BrapiError):
            await client.catalog()
