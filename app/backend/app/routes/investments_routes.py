"""Investments routes (admin only for now): HTTP concerns only. Rules live in InvestmentService."""

from fastapi import APIRouter, Depends, Query, Response, status

from app.core.security import require_admin
from app.routes.dependencies import get_investment_reader, get_investment_service
from app.schemas.investments import (
    AssetCreate,
    AssetDetailResponse,
    AssetKind,
    AssetUpdate,
    CashMovementCreate,
    CashResponse,
    LookupItem,
    MaturityAmountUpdate,
    MovementCreate,
    MovementFilter,
    MovementHistoryResponse,
    Period,
    PortfolioOverviewResponse,
)
from app.services.investment_service import HISTORY_MAX_LIMIT, InvestmentService

router = APIRouter(
    prefix="/investments", tags=["Investments"], dependencies=[Depends(require_admin)]
)

#: Default page of the movement history.
HISTORY_DEFAULT_LIMIT = 20
LOOKUP_QUERY_MAX = 40


@router.get(
    "/overview", response_model=PortfolioOverviewResponse, summary="Carteira: tudo o que a tela lê"
)
async def overview(
    institution: str | None = Query(None, max_length=16, description="bank_code; vazio = todas"),
    period: Period = Query("6m"),
    service: InvestmentService = Depends(get_investment_reader),
) -> PortfolioOverviewResponse:
    return await service.overview(institution, period)


@router.get(
    "/movements",
    response_model=MovementHistoryResponse,
    summary="Histórico de aportes, resgates e caixa",
)
async def movements(
    institution: str | None = Query(None, max_length=16),
    kind: MovementFilter = Query("all"),
    period: Period = Query("6m"),
    cursor: str | None = Query(None, max_length=12),
    limit: int = Query(HISTORY_DEFAULT_LIMIT, ge=1, le=HISTORY_MAX_LIMIT),
    service: InvestmentService = Depends(get_investment_reader),
) -> MovementHistoryResponse:
    return await service.history(institution, kind, period, cursor=cursor, limit=limit)


@router.get("/lookup", response_model=list[LookupItem], summary="Códigos B3 e títulos do Tesouro")
async def lookup(
    kind: AssetKind = Query(...),
    q: str = Query("", max_length=LOOKUP_QUERY_MAX),
    service: InvestmentService = Depends(get_investment_reader),
) -> list[LookupItem]:
    return await service.lookup(kind, q)


@router.get(
    "/assets/{asset_id}", response_model=AssetDetailResponse, summary="Investimento e movimentos"
)
async def asset_detail(
    asset_id: int, service: InvestmentService = Depends(get_investment_reader)
) -> AssetDetailResponse:
    return await service.asset_detail(asset_id)


@router.post(
    "/assets",
    response_model=AssetDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Novo investimento",
)
async def create_asset(
    payload: AssetCreate, service: InvestmentService = Depends(get_investment_service)
) -> AssetDetailResponse:
    return await service.create_asset(payload)


@router.put("/assets/{asset_id}", response_model=AssetDetailResponse, summary="Editar investimento")
async def update_asset(
    asset_id: int,
    payload: AssetUpdate,
    service: InvestmentService = Depends(get_investment_service),
) -> AssetDetailResponse:
    return await service.update_asset(asset_id, payload)


@router.delete(
    "/assets/{asset_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Excluir investimento"
)
async def delete_asset(
    asset_id: int, service: InvestmentService = Depends(get_investment_service)
) -> Response:
    await service.delete_asset(asset_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/assets/{asset_id}/movements",
    response_model=AssetDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Aporte ou resgate",
)
async def add_movement(
    asset_id: int,
    payload: MovementCreate,
    service: InvestmentService = Depends(get_investment_service),
) -> AssetDetailResponse:
    return await service.add_movement(asset_id, payload)


@router.patch(
    "/assets/{asset_id}/movements/{movement_id}",
    response_model=AssetDetailResponse,
    summary="Valor recebido no vencimento",
)
async def update_maturity_amount(
    asset_id: int,
    movement_id: int,
    payload: MaturityAmountUpdate,
    service: InvestmentService = Depends(get_investment_service),
) -> AssetDetailResponse:
    return await service.update_maturity_amount(asset_id, movement_id, payload.amount)


@router.delete(
    "/assets/{asset_id}/movements/{movement_id}",
    response_model=AssetDetailResponse,
    summary="Excluir movimento",
)
async def delete_movement(
    asset_id: int, movement_id: int, service: InvestmentService = Depends(get_investment_service)
) -> AssetDetailResponse:
    return await service.delete_movement(asset_id, movement_id)


@router.post(
    "/cash/movements",
    response_model=CashResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Depositar, retirar ou ajustar o caixa",
)
async def add_cash_movement(
    payload: CashMovementCreate, service: InvestmentService = Depends(get_investment_service)
) -> CashResponse:
    return await service.add_cash_movement(payload)
