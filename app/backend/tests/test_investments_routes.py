"""Investments HTTP routes: admin guard, user isolation and the main flows end to end."""

import pytest

ASSET = {
    "kind": "cdb",
    "bank_code": "260",
    "name": "CDB Nubank",
    "indexer": "cdi",
    "rate": "110",
    "maturity_date": "2030-01-02",
    "first_movement": {"kind": "contribution", "date": "2026-01-02", "amount": "1000"},
}


@pytest.mark.asyncio
async def test_create_then_read_overview_detail_and_history(client):
    created = await client.post("/investments/assets", json=ASSET)
    assert created.status_code == 201
    asset_id = created.json()["asset"]["id"]

    overview = (await client.get("/investments/overview?period=all")).json()
    assert [a["id"] for a in overview["assets"]] == [asset_id]
    assert overview["totals"]["invested"] == 1000.0
    assert overview["allocation"][0]["group"] == "bank"

    detail = (await client.get(f"/investments/assets/{asset_id}")).json()
    assert detail["movements"][0]["source"] == "external"

    history = (await client.get("/investments/movements?period=all&limit=5")).json()
    assert history["total"] == 1 and history["items"][0]["kind"] == "contribution"


@pytest.mark.asyncio
async def test_movement_cash_and_maturity_flows(client):
    asset_id = (await client.post("/investments/assets", json=ASSET)).json()["asset"]["id"]

    deposit = await client.post(
        "/investments/cash/movements",
        json={"kind": "deposit", "bank_code": "260", "date": "2026-02-01", "amount": "300"},
    )
    assert deposit.status_code == 201 and deposit.json()["total"] == 300.0

    from_cash = await client.post(
        f"/investments/assets/{asset_id}/movements",
        json={"kind": "contribution", "source": "cash", "date": "2026-02-02", "amount": "200"},
    )
    assert from_cash.status_code == 201
    too_much = await client.post(
        f"/investments/assets/{asset_id}/movements",
        json={"kind": "contribution", "source": "cash", "date": "2026-02-02", "amount": "200"},
    )
    assert too_much.status_code == 400
    assert too_much.json()["detail"].startswith("Caixa insuficiente")


@pytest.mark.asyncio
async def test_invalid_payloads_are_rejected(client):
    no_ticker = {
        **ASSET,
        "kind": "stock",
        "first_movement": {
            "kind": "contribution",
            "date": "2026-01-02",
            "quantity": "1",
            "unit_price": "10",
        },
    }
    assert (await client.post("/investments/assets", json=no_ticker)).status_code == 422
    bad_period = await client.get("/investments/overview?period=5y")
    assert bad_period.status_code == 422
    assert (await client.get("/investments/assets/999")).status_code == 404


@pytest.mark.asyncio
async def test_routes_are_admin_only_and_data_is_isolated(clients_ctrl):
    client = clients_ctrl
    switch = client.switch
    asset_id = (await client.post("/investments/assets", json=ASSET)).json()["asset"]["id"]

    switch(2)  # another admin
    assert (await client.get(f"/investments/assets/{asset_id}")).status_code == 404
    assert (await client.get("/investments/overview")).json()["assets"] == []
    assert (await client.delete(f"/investments/assets/{asset_id}")).status_code == 404

    switch(3)  # role user
    assert (await client.get("/investments/overview")).status_code == 403


@pytest.mark.asyncio
async def test_routes_require_authentication(client_no_auth):
    assert (await client_no_auth.get("/investments/overview")).status_code == 401
