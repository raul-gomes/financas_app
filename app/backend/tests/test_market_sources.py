"""Public market sources of the investments job: BCB SGS series and the Tesouro Direto CSV."""

from datetime import date
from decimal import Decimal

import httpx
import pytest

from app.services.market_sources import (
    BCB_MAX_WINDOW_YEARS,
    BcbClient,
    MarketSourceError,
    TesouroClient,
    tesouro_symbol,
)

TESOURO_HEADER = (
    "Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha;"
    "PU Compra Manha;PU Venda Manha;PU Base Manha"
)


def bcb_with(handler) -> BcbClient:
    return BcbClient(transport=httpx.MockTransport(handler))


@pytest.mark.asyncio
async def test_bcb_series_parses_brazilian_dates_and_decimal_values():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/dados/serie/bcdata.sgs.12/dados"
        assert request.url.params["formato"] == "json"
        assert request.url.params["dataInicial"] == "01/12/2026"
        assert request.url.params["dataFinal"] == "10/12/2026"
        return httpx.Response(
            200,
            json=[
                {"data": "01/12/2026", "valor": "0.050788"},
                {"data": "02/12/2026", "valor": "0.05"},
            ],
        )

    async with bcb_with(handler) as bcb:
        rows = await bcb.series(12, date(2026, 12, 1), date(2026, 12, 10))

    assert rows == [(date(2026, 12, 1), Decimal("0.050788")), (date(2026, 12, 2), Decimal("0.05"))]


@pytest.mark.asyncio
async def test_bcb_splits_long_ranges_into_ten_year_windows():
    windows: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        windows.append((request.url.params["dataInicial"], request.url.params["dataFinal"]))
        return httpx.Response(200, json=[])

    async with bcb_with(handler) as bcb:
        await bcb.series(12, date(2004, 1, 1), date(2026, 12, 10))

    assert BCB_MAX_WINDOW_YEARS == 10
    assert windows == [
        ("01/01/2004", "31/12/2013"),
        ("01/01/2014", "31/12/2023"),
        ("01/01/2024", "10/12/2026"),
    ]


@pytest.mark.asyncio
async def test_bcb_range_without_data_is_empty_not_an_error():
    async with bcb_with(lambda request: httpx.Response(404, json={"error": "sem dados"})) as bcb:
        assert await bcb.series(12, date(2026, 12, 10), date(2026, 12, 10)) == []


@pytest.mark.asyncio
async def test_bcb_start_after_end_does_not_call():
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("no call expected")

    async with bcb_with(handler) as bcb:
        assert await bcb.series(12, date(2026, 12, 11), date(2026, 12, 10)) == []


@pytest.mark.asyncio
async def test_bcb_server_error_and_garbage_raise_market_source_error():
    async with bcb_with(lambda request: httpx.Response(503)) as bcb:
        with pytest.raises(MarketSourceError):
            await bcb.series(12, date(2026, 12, 1), date(2026, 12, 2))
    async with bcb_with(lambda request: httpx.Response(200, text="<html>")) as bcb:
        with pytest.raises(MarketSourceError):
            await bcb.series(12, date(2026, 12, 1), date(2026, 12, 2))


@pytest.mark.parametrize(
    ("title", "maturity", "symbol"),
    [
        ("Tesouro Selic", date(2029, 3, 1), "SELIC2029"),
        ("Tesouro Prefixado", date(2027, 1, 1), "PREFIXADO2027"),
        ("Tesouro Prefixado com Juros Semestrais", date(2035, 1, 1), "PREFIXADOJ2035"),
        ("Tesouro IPCA+", date(2035, 5, 15), "IPCA2035"),
        ("Tesouro IPCA+ com Juros Semestrais", date(2040, 8, 15), "IPCAJ2040"),
        ("Tesouro IGPM+ com Juros Semestrais", date(2031, 1, 1), "IGPMJ2031"),
        ("Tesouro Renda+ Aposentadoria Extra", date(2065, 12, 15), "RENDA2065"),
        ("Tesouro Educa+", date(2030, 12, 15), "EDUCA2030"),
        ("Tesouro Novo Titulo", date(2030, 1, 1), None),
    ],
)
def test_tesouro_symbol_is_the_title_family_plus_the_maturity_year(title, maturity, symbol):
    assert tesouro_symbol(title, maturity) == symbol


def tesouro_with(body: str) -> TesouroClient:
    return TesouroClient(
        transport=httpx.MockTransport(lambda request: httpx.Response(200, text=body))
    )


@pytest.mark.asyncio
async def test_tesouro_prices_read_the_selling_unit_price_of_each_day():
    body = "\n".join(
        [
            TESOURO_HEADER,
            "Tesouro IPCA+;15/05/2035;09/12/2026;7,10;7,22;2310,45;2290,12;2290,12",
            "Tesouro Selic;01/03/2029;08/12/2026;0,06;0,07;20450,99;20435,99;20435,99",
            "Tesouro Novo Titulo;01/01/2030;09/12/2026;1,00;1,00;1000,00;999,00;999,00",
            "",
        ]
    )
    async with tesouro_with(body) as tesouro:
        prices = await tesouro.prices()

    assert [(p.symbol, p.name, p.maturity_date, p.date, p.price) for p in prices] == [
        (
            "IPCA2035",
            "Tesouro IPCA+ 2035",
            date(2035, 5, 15),
            date(2026, 12, 9),
            Decimal("2290.12"),
        ),
        (
            "SELIC2029",
            "Tesouro Selic 2029",
            date(2029, 3, 1),
            date(2026, 12, 8),
            Decimal("20435.99"),
        ),
    ]


@pytest.mark.asyncio
async def test_tesouro_skips_malformed_rows_and_rejects_an_unknown_layout():
    body = "\n".join(
        [
            TESOURO_HEADER,
            "Tesouro Selic;01/03/2029;xx;0,06;0,07;1;;1",
            "Tesouro Selic;01/03/2029;08/12/2026;0;0;1;2,5;2",
        ]
    )
    async with tesouro_with(body) as tesouro:
        assert [p.price for p in await tesouro.prices()] == [Decimal("2.5")]

    async with tesouro_with("a;b;c\n1;2;3") as tesouro:
        with pytest.raises(MarketSourceError):
            await tesouro.prices()
