"""GET /transacoes/sugestoes: descriptions already used, with the latest category and payment method."""

import pytest

SUGGESTIONS_URL = "/transacoes/sugestoes"


def _payload(description: str, day: int, **overrides) -> dict:
    payload = {
        "amount": 50.0,
        "description": description,
        "transaction_date": f"2026-03-{day:02d}T10:00:00",
        "type": "expense",
        "entity_type": "individual",
        "payment_method": "pix",
        "category_name": "Transporte",
        "subcategory_name": "Combustível",
    }
    payload.update(overrides)
    return payload


async def _add(client, description: str, day: int, **overrides) -> None:
    response = await client.post("/transacoes/", json=_payload(description, day, **overrides))
    assert response.status_code == 201, response.text


async def _suggest(client, text: str, **params) -> list[dict]:
    query = {"q": text, "type": "expense", "entity_type": "individual", **params}
    response = await client.get(SUGGESTIONS_URL, params=query)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.asyncio
async def test_suggestion_carries_the_latest_category_subcategory_and_payment_method(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Gasolina", 1, payment_method="pix")
    await _add(
        clients_ctrl,
        "Gasolina",
        5,
        payment_method="credit",
        category_name="Carro",
        subcategory_name="Posto",
    )

    assert await _suggest(clients_ctrl, "gaso") == [
        {
            "description": "Gasolina",
            "category_name": "Carro",
            "subcategory_name": "Posto",
            "payment_method": "credit",
        }
    ]


@pytest.mark.asyncio
async def test_descriptions_differing_only_in_case_or_spaces_are_one_suggestion(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "mercado", 1)
    await _add(clients_ctrl, " Mercado ", 2)

    suggestions = await _suggest(clients_ctrl, "merc")

    assert [s["description"] for s in suggestions] == ["Mercado"]


@pytest.mark.asyncio
async def test_suggestions_contain_the_text_and_come_most_recent_first(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Posto Shell", 1)
    await _add(clients_ctrl, "Gasolina posto", 3)
    await _add(clients_ctrl, "Farmácia", 4)

    suggestions = await _suggest(clients_ctrl, "POSTO")

    assert [s["description"] for s in suggestions] == ["Gasolina posto", "Posto Shell"]


@pytest.mark.asyncio
async def test_suggestions_follow_the_type_and_scope_of_the_form(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Gasolina PF", 1)
    await _add(clients_ctrl, "Gasolina PJ", 2, entity_type="business")
    await _add(clients_ctrl, "Gasolina reembolso", 3, type="income")

    assert [s["description"] for s in await _suggest(clients_ctrl, "gaso")] == ["Gasolina PF"]
    business = await _suggest(clients_ctrl, "gaso", entity_type="business")
    assert [s["description"] for s in business] == ["Gasolina PJ"]


@pytest.mark.asyncio
async def test_accents_are_ignored_in_the_text_and_the_descriptions(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Gás de cozinha", 1)
    await _add(clients_ctrl, "Gasolina", 2)
    await _add(clients_ctrl, "Farmácia", 3)

    assert [s["description"] for s in await _suggest(clients_ctrl, "gas")] == [
        "Gasolina",
        "Gás de cozinha",
    ]
    assert [s["description"] for s in await _suggest(clients_ctrl, "FARMÁ")] == ["Farmácia"]
    assert [s["description"] for s in await _suggest(clients_ctrl, "farma")] == ["Farmácia"]


@pytest.mark.asyncio
async def test_installment_rows_are_not_suggested(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Notebook", 1, total_installments=3, payment_method="credit")

    assert await _suggest(clients_ctrl, "note") == []


@pytest.mark.asyncio
async def test_suggestions_are_limited(clients_ctrl):
    clients_ctrl.switch(1)
    for day in range(1, 6):
        await _add(clients_ctrl, f"Uber {day}", day)

    suggestions = await _suggest(clients_ctrl, "uber", limit=2)

    assert [s["description"] for s in suggestions] == ["Uber 5", "Uber 4"]


@pytest.mark.asyncio
async def test_like_wildcards_in_the_text_are_literal(clients_ctrl):
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Mercado", 1)

    assert await _suggest(clients_ctrl, "%_") == []


@pytest.mark.asyncio
async def test_suggestions_never_include_another_users_descriptions(clients_ctrl):
    clients_ctrl.switch(2)
    await _add(clients_ctrl, "Gasolina deles", 1)
    clients_ctrl.switch(1)
    await _add(clients_ctrl, "Gasolina minha", 2)

    assert [s["description"] for s in await _suggest(clients_ctrl, "gaso")] == ["Gasolina minha"]


@pytest.mark.asyncio
async def test_text_shorter_than_two_characters_is_rejected(clients_ctrl):
    clients_ctrl.switch(1)
    response = await clients_ctrl.get(
        SUGGESTIONS_URL, params={"q": "g", "type": "expense", "entity_type": "individual"}
    )
    assert response.status_code == 422
