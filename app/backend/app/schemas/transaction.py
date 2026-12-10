from datetime import date, datetime
from enum import Enum
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# Paginated transactions listing (GET /transacoes/paginated)
TRANSACTIONS_DEFAULT_PAGE_SIZE = 30
TRANSACTIONS_MAX_PAGE_SIZE = 100
TRANSACTIONS_SEARCH_MAX_LENGTH = 100
SUGGESTIONS_MIN_QUERY_LENGTH = 2
SUGGESTIONS_DEFAULT_LIMIT = 8
SUGGESTIONS_MAX_LIMIT = 20


class TipoTransacao(str, Enum):
    ENTRADA = "income"
    SAIDA = "expense"
    INVESTIMENTO = "investment"


class NaturezaTransacao(str, Enum):
    PF = "individual"
    PJ = "business"


class TipoPagamento(str, Enum):
    CREDITO = "credit"
    DEBITO = "debit"
    PIX = "pix"
    TRANSFERENCIA = "transfer"
    DINHEIRO = "cash"
    BOLETO = "boleto"


class TransacaoBase(BaseModel):
    amount: float = Field(..., gt=0, description="Valor de transação")
    description: str = Field(..., min_length=1, max_length=500)
    installment_number: int | None = Field(None, ge=1)
    total_installments: int | None = Field(None, ge=1)
    is_installment: bool = Field(False, description="Indica se a transação é parcelada")
    bank_code: str | None = Field(None, description="Código COMPE do banco")
    payment_method: str = Field(..., description="Forma de pagamento (aceita qualquer string)")
    transaction_date: datetime = Field(...)

    @field_validator("transaction_date", mode="after")
    @classmethod
    def strip_timezone(cls, v):
        if v is not None and v.tzinfo is not None:
            return v.replace(tzinfo=None)
        return v


class TransacaoCreate(TransacaoBase):
    type: TipoTransacao
    entity_type: NaturezaTransacao

    category_id: int | None = Field(None, description="ID da categoria")
    category_name: str | None = Field(None, description="Nome da categoria")

    subcategory_id: int | None = Field(None, description="ID da subcategoria")
    subcategory_name: str | None = Field(None, description="Nome da subcategoria")

    @model_validator(mode="before")
    def check_category(cls, values):
        cid, cnome = values.get("category_id"), values.get("category_name")
        if not cid and not cnome:
            raise ValueError("Informe category_id ou category_name")
        return values

    @model_validator(mode="before")
    def check_subcategory(cls, values):
        sid, snome = values.get("subcategory_id"), values.get("subcategory_name")
        if not sid and not snome:
            raise ValueError("Informe subcategory_id ou subcategory_name")
        return values


class TransacaoResponse(TransacaoBase):
    id: int
    group_id: UUID
    type: TipoTransacao
    entity_type: NaturezaTransacao
    category_id: int
    subcategory_id: int
    category_name: str | None = None
    subcategory_name: str | None = None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="before")
    @classmethod
    def extract_names(cls, data: any) -> any:
        # If it's an ORM object with loaded relationships
        if hasattr(data, "category") and data.category:
            data.category_name = data.category.name
        if hasattr(data, "subcategory") and data.subcategory:
            data.subcategory_name = data.subcategory.name
        return data

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class TransacaoPageResponse(BaseModel):
    """One page of transactions, newest first (date desc, id desc).

    Frontend uses: items (rows), total (counter), has_more + next_cursor ("Carregar mais").
    """

    items: list[TransacaoResponse]
    total: int = Field(..., ge=0, description="Total de transações que casam com os filtros")
    limit: int = Field(..., ge=1, description="Tamanho de página solicitado")
    has_more: bool = Field(..., description="Existem mais páginas após esta")
    next_cursor: str | None = Field(
        None, description="Cursor opaco para a próxima página (null na última)"
    )


class DescriptionSuggestion(BaseModel):
    """A description the user already used, with the setup of its latest transaction."""

    description: str
    category_name: str
    subcategory_name: str
    payment_method: str


class TransacaoUpdate(BaseModel):
    amount: float | None = Field(None, gt=0, description="Valor da transação")
    description: str | None = Field(
        None, min_length=1, max_length=500, description="Descrição da transação"
    )
    installment_number: int | None = Field(None, ge=1, description="Número de parcelas")
    total_installments: int | None = Field(None, ge=1, description="Total de parcelas")
    is_installment: bool | None = Field(None, description="Indica se a transação é parcelada")
    transaction_date: datetime | None = Field(None, description="Data da transação")
    type: TipoTransacao | None = Field(None, description="Tipo da transação")
    entity_type: NaturezaTransacao | None = Field(None, description="Entity type da transação")
    payment_method: str | None = Field(None, description="Forma de pagamento")

    category_id: int | None = Field(None, description="ID da categoria")
    category_name: str | None = Field(None, description="Nome da categoria")

    subcategory_id: int | None = Field(None, description="ID da subcategoria")
    subcategory_name: str | None = Field(None, description="Nome da subcategoria")
    bank_code: str | None = Field(None, description="Código do banco")

    @model_validator(mode="before")
    def check_category(cls, values: dict) -> dict:
        # Só checa se algum campo foi enviado
        if "category_id" in values or "category_name" in values:
            cid = values.get("category_id")
            cnome = values.get("category_name")
            if cid is None and not cnome:
                raise ValueError("Informe category_id ou category_name")
        return values

    @model_validator(mode="before")
    def check_subcategory(cls, values: dict) -> dict:
        # Só checa se algum campo foi enviado
        if "subcategory_id" in values or "subcategory_name" in values:
            sid = values.get("subcategory_id")
            snome = values.get("subcategory_name")
            if sid is None and not snome:
                raise ValueError("Informe subcategory_id ou subcategory_name")
        return values

    model_config = ConfigDict(from_attributes=True)


# ===== Duplicate Checking =====


class SingleDuplicateCheckItem(BaseModel):
    index: int
    transaction_date: date
    amount: float


class DuplicateCheckRequest(BaseModel):
    transaction_date: date | None = None
    amount: float | None = None
    transactions: list[SingleDuplicateCheckItem] | None = None


class DuplicateInfo(BaseModel):
    id: int
    description: str
    amount: float
    transaction_date: datetime
    type: str
    entity_type: str
    category_name: str | None = None
    subcategory_name: str | None = None
    payment_method: str | None = None
    created_at: datetime | None = None


class SingleDuplicateCheckResult(BaseModel):
    index: int
    has_duplicate: bool
    duplicates: list[DuplicateInfo]


class DuplicateCheckResponse(BaseModel):
    results: list[SingleDuplicateCheckResult]


# ===== Duplicate Resolution (for Pluggy sync) =====


class DuplicateResolution(BaseModel):
    new_id: int
    existing_id: int
    action: str = Field(..., pattern=r"^(keep_both|keep_new|keep_existing)$")


class ResolveDuplicatesRequest(BaseModel):
    resolutions: list[DuplicateResolution]


class ResolveDuplicatesResponse(BaseModel):
    resolved: int
    deleted: int
    kept: int
