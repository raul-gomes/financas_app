# app/db/repositories/transacao.py

import base64
import binascii
import calendar
from dataclasses import dataclass
from datetime import date, datetime, time
from typing import Self
from uuid import uuid4

from dateutil.relativedelta import relativedelta
from fastapi import Depends
from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.br_number import parse_br_amount
from app.core.database import get_session
from app.core.errors import ValidationError
from app.db.models.category import CategoryORM, SubcategoryORM
from app.db.models.transaction import TransactionORM
from app.db.models.user_bank import UserBankORM
from app.db.repositories.category import CategoriaRepository
from app.db.repositories.subcategory import SubcategoriaRepository
from app.logger import log_database_operation
from app.schemas.categories import CategoriaCreate
from app.schemas.subcategory import SubcategoriaCreate
from app.schemas.transaction import TransacaoCreate, TransacaoUpdate

# Escape character for LIKE patterns built from user-supplied search text
LIKE_ESCAPE = "\\"
# Half a cent: an amount search matches the value to the cent despite float storage
AMOUNT_MATCH_TOLERANCE = 0.005


def _escape_like(text: str) -> str:
    """Escapes LIKE wildcards so user text matches literally (use with ``escape=LIKE_ESCAPE``)."""
    return (
        text.replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", f"{LIKE_ESCAPE}%")
        .replace("_", f"{LIKE_ESCAPE}_")
    )


class InvalidCursorError(ValueError):
    """Raised when a pagination cursor cannot be decoded."""


@dataclass(frozen=True)
class TransactionCursor:
    """Keyset position: the last row of the previous page (date desc, id desc)."""

    transaction_date: datetime
    id: int

    def encode(self) -> str:
        """Returns an opaque URL-safe token for this position."""
        raw = f"{self.transaction_date.isoformat()}|{self.id}"
        return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")

    @classmethod
    def decode(cls, token: str) -> Self:
        """Parses a token produced by :meth:`encode`.

        Raises:
            InvalidCursorError: when the token is malformed.
        """
        try:
            padded = token + "=" * (-len(token) % 4)
            raw = base64.urlsafe_b64decode(padded.encode()).decode()
            date_part, id_part = raw.split("|")
            return cls(datetime.fromisoformat(date_part), int(id_part))
        except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
            raise InvalidCursorError("Cursor inválido") from exc


@dataclass(frozen=True)
class TransactionFilters:
    """Optional filters of the paginated listing (all combined with AND)."""

    start_date: datetime | None = None
    end_date: datetime | None = None
    entity_type: str | None = None
    type: str | None = None
    category_id: int | None = None
    search: str | None = None


@dataclass(frozen=True)
class TransactionPage:
    """One page of rows plus the total count for the same filters."""

    items: list[TransactionORM]
    total: int
    next_cursor: TransactionCursor | None


class TransacaoRepository:
    def __init__(self, db: AsyncSession = Depends(get_session)):
        self.db = db
        self.categoria_repo = CategoriaRepository(db)
        self.subcategoria_repo = SubcategoriaRepository(db)

    @staticmethod
    def _category_cache_key(row: dict) -> tuple | None:
        """Cache key for a row's category: by id, else by (name, entity type)."""
        if row.get("category_id"):
            return ("id", row["category_id"])
        if row.get("category_name"):
            return ("name", row["category_name"], row["entity_type"])
        return None

    def _calculate_installment_amount(self, total_amount: float, total_installments: int) -> float:
        return round(total_amount / total_installments, 2)

    def _generate_installment_dates(
        self, base_date: datetime, total_installments: int
    ) -> list[datetime]:
        dates = []

        for i in range(total_installments):
            if i == 0:
                dates.append(base_date)
            else:
                mes_alvo = base_date + relativedelta(months=i)
                # Preserva o mesmo dia do mês da transação original
                # Se o dia não existir no mês alvo (ex: 31 em fevereiro), usa o último dia do mês
                ultimo_dia = calendar.monthrange(mes_alvo.year, mes_alvo.month)[1]
                dia = min(base_date.day, ultimo_dia)
                dates.append(mes_alvo.replace(day=dia))

        return dates

    def _create_transactions(
        self,
        obj_in,
        group_id: str,
        installment_number: int,
        total_installments: int,
        amount: float,
        transaction_date: datetime,
        category_id=int,
        sub_id=int,
        *,
        user_id: int,
    ) -> TransactionORM:
        return TransactionORM(
            group_id=group_id,
            type=obj_in.type,
            amount=amount,
            description=f"{obj_in.description} - parcela {installment_number}/{total_installments}",
            transaction_date=transaction_date,
            payment_method=obj_in.payment_method,
            entity_type=obj_in.entity_type,
            installment_number=installment_number,
            total_installments=total_installments,
            is_installment=True,
            bank_code=obj_in.bank_code,
            category_id=category_id,
            subcategory_id=sub_id,
            user_id=user_id,
        )

    def _adjust_last_installment(self, transactions: list, amount: float):
        if not transactions:
            return

        total_parcelas = sum(t.amount for t in transactions)
        diferenca = round(amount - total_parcelas, 2)

        if diferenca != 0:
            transactions[-1].amount = round(transactions[-1].amount + diferenca, 2)

    async def _create_installment_transactions(
        self,
        obj_in,
        group_id: str,
        category_id: int,
        sub_id: int,
        user_id: int,
    ):
        total_installments = obj_in.total_installments
        amount = self._calculate_installment_amount(obj_in.amount, total_installments)
        installment_dates = self._generate_installment_dates(
            obj_in.transaction_date, total_installments
        )

        created_transactions = []

        for i in range(total_installments):
            transacao = self._create_transactions(
                obj_in=obj_in,
                group_id=group_id,
                installment_number=i + 1,
                total_installments=total_installments,
                amount=amount,
                transaction_date=installment_dates[i],
                category_id=category_id,
                sub_id=sub_id,
                user_id=user_id,
            )
            self.db.add(transacao)
            created_transactions.append(transacao)

        self._adjust_last_installment(created_transactions, obj_in.amount)

        await self.db.flush()

        for transacao in created_transactions:
            await self.db.refresh(transacao)

        return created_transactions

    async def create(self, obj_in: TransacaoCreate, user_id: int) -> TransactionORM:
        log = log_database_operation(
            operation="create",
            collection="transacoes",
            payload=obj_in.model_dump(),
            user_id=user_id,
        )
        group_id = str(uuid4())

        # 1) Categoria: se id não informado, busca ou cria por nome
        if obj_in.category_id is not None:
            categoria = await self.categoria_repo.get_by_id(obj_in.category_id, user_id)
            if not categoria:
                raise ValidationError("Categoria não encontrada")
        else:
            categoria = await self.categoria_repo.get_by_nome_for_entity(
                obj_in.category_name, obj_in.entity_type, user_id
            )
            if not categoria:
                # Cria a categoria com o nome exato enviado e tipo = tipo da transação
                categoria = await self.categoria_repo.create(
                    user_id,
                    CategoriaCreate(
                        category_name=obj_in.category_name,
                        entity_type=obj_in.entity_type,
                        limit=0,
                        type=obj_in.type.value,
                        subcategories=[],
                    ),
                )

        # 2) Subcategoria: se id não informado, busca ou cria por nome sob a categoria
        if obj_in.subcategory_id is not None:
            sub = await self.subcategoria_repo.get_by_id(obj_in.subcategory_id, user_id)
            if not sub or sub.category_id != categoria.id:
                raise ValidationError("Subcategoria inválida")
        else:
            sub = await self.subcategoria_repo.get_by_nome_and_categoria(
                obj_in.subcategory_name, categoria.id, user_id
            )
            if not sub:
                sub = await self.subcategoria_repo.create(
                    categoria_id=categoria.id,
                    user_id=user_id,
                    obj_in=SubcategoriaCreate(subcategory_name=obj_in.subcategory_name),
                )

        # 3) Cria a transação usando os IDs resolvidos
        try:
            if obj_in.total_installments is not None and obj_in.total_installments > 1:
                transacoes = await self._create_installment_transactions(
                    obj_in, group_id, categoria.id, sub.id, user_id
                )
                log.info(f"Transação {group_id} criada, com {len(transacoes)} parcelas")
                return transacoes[0]
            else:
                inst = TransactionORM(
                    amount=obj_in.amount,
                    description=obj_in.description,
                    installment_number=obj_in.installment_number,
                    total_installments=obj_in.total_installments,
                    is_installment=obj_in.is_installment,
                    transaction_date=obj_in.transaction_date,
                    type=obj_in.type.value,
                    entity_type=obj_in.entity_type.value,
                    payment_method=obj_in.payment_method,
                    bank_code=obj_in.bank_code,
                    category_id=categoria.id,
                    subcategory_id=sub.id,
                    group_id=group_id,
                    user_id=user_id,
                )

            self.db.add(inst)
            await self.db.flush()
            try:
                await self.db.refresh(inst)
            except SQLAlchemyError as refresh_err:
                log.error(f"Erro ao refresh transação: {refresh_err}")
                inst = await self.get_by_id(inst.id, user_id) or inst
            log.info(f"Transação {inst.id} criada")
            return inst
        except IntegrityError as exc:
            raise ValidationError("Erro ao criar transação (integridade)") from exc
        except Exception as e:
            log.error(f"Erro inesperado ao criar transação: {type(e).__name__}: {e}", exc_info=True)
            raise

    async def get_all(
        self,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        limit: int = 100,
        offset: int = 0,
        *,
        user_id: int,
    ) -> list[TransactionORM]:
        stmt = select(TransactionORM)
        stmt = stmt.where(TransactionORM.user_id == user_id)
        if start_date:
            stmt = stmt.where(TransactionORM.transaction_date >= start_date)
        if end_date:
            # Ajusta para incluir toda a faixa do dia final
            data_final_completo = datetime.combine(end_date.date(), time.max)
            stmt = stmt.where(TransactionORM.transaction_date <= data_final_completo)

        stmt = (
            stmt.order_by(TransactionORM.transaction_date.desc(), TransactionORM.id.desc())
            .limit(limit)
            .offset(offset)
        )
        result = await self.db.execute(stmt)
        return result.unique().scalars().all()

    @staticmethod
    def _apply_filters(stmt: Select, user_id: int, filters: TransactionFilters) -> Select:
        """Applies the user scope and every optional filter to a transactions statement."""
        stmt = stmt.where(TransactionORM.user_id == user_id)
        if filters.start_date is not None:
            stmt = stmt.where(TransactionORM.transaction_date >= filters.start_date)
        if filters.end_date is not None:
            end_of_day = datetime.combine(filters.end_date.date(), time.max)
            stmt = stmt.where(TransactionORM.transaction_date <= end_of_day)
        if filters.entity_type is not None:
            stmt = stmt.where(TransactionORM.entity_type == filters.entity_type)
        if filters.type is not None:
            stmt = stmt.where(TransactionORM.type == filters.type)
        if filters.category_id is not None:
            stmt = stmt.where(TransactionORM.category_id == filters.category_id)
        if filters.search:
            pattern = f"%{_escape_like(filters.search)}%"
            matches = [
                TransactionORM.description.ilike(pattern, escape=LIKE_ESCAPE),
                TransactionORM.payment_method.ilike(pattern, escape=LIKE_ESCAPE),
                TransactionORM.category.has(CategoryORM.name.ilike(pattern, escape=LIKE_ESCAPE)),
                TransactionORM.subcategory.has(
                    SubcategoryORM.name.ilike(pattern, escape=LIKE_ESCAPE)
                ),
                # Bank name: only the banks the user registered (never another user's)
                TransactionORM.bank_code.in_(
                    select(UserBankORM.bank_code).where(
                        UserBankORM.user_id == user_id,
                        UserBankORM.bank_name.ilike(pattern, escape=LIKE_ESCAPE),
                    )
                ),
            ]
            amount = parse_br_amount(filters.search)
            if amount is not None:
                # Exact value to the cent: amounts are floats, so compare within half a cent
                value = float(amount)
                matches.append(
                    TransactionORM.amount.between(
                        value - AMOUNT_MATCH_TOLERANCE, value + AMOUNT_MATCH_TOLERANCE
                    )
                )
            stmt = stmt.where(or_(*matches))
        return stmt

    async def list_page(
        self,
        user_id: int,
        filters: TransactionFilters,
        limit: int,
        cursor: TransactionCursor | None = None,
    ) -> TransactionPage:
        """Returns one keyset page (date desc, id desc) plus the total for the filters.

        Fetches ``limit + 1`` rows to know whether another page exists without a second query.
        """
        total_stmt = self._apply_filters(
            select(func.count()).select_from(TransactionORM), user_id, filters
        )
        total = (await self.db.execute(total_stmt)).scalar_one()

        stmt = self._apply_filters(
            select(TransactionORM),
            user_id,
            filters,
        )
        if cursor is not None:
            stmt = stmt.where(
                or_(
                    TransactionORM.transaction_date < cursor.transaction_date,
                    and_(
                        TransactionORM.transaction_date == cursor.transaction_date,
                        TransactionORM.id < cursor.id,
                    ),
                )
            )
        stmt = stmt.order_by(TransactionORM.transaction_date.desc(), TransactionORM.id.desc())
        rows = list((await self.db.execute(stmt.limit(limit + 1))).unique().scalars().all())

        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = (
            TransactionCursor(items[-1].transaction_date, items[-1].id) if has_more else None
        )
        return TransactionPage(items=items, total=total, next_cursor=next_cursor)

    async def description_suggestions(
        self, user_id: int, text: str, type: str, entity_type: str, limit: int
    ) -> list[TransactionORM]:
        """Latest transaction of each distinct description (case and spaces ignored) containing
        ``text`` (accents ignored), for the given type and scope, most recent first.

        Installment rows are skipped: their descriptions carry the "parcela n/N" suffix.
        """
        pattern = f"%{_escape_like(text.strip())}%"
        normalized = func.lower(func.trim(TransactionORM.description))
        ranked = (
            select(
                TransactionORM.id.label("id"),
                func.row_number()
                .over(
                    partition_by=normalized,
                    order_by=(TransactionORM.transaction_date.desc(), TransactionORM.id.desc()),
                )
                .label("rank"),
            )
            .where(
                TransactionORM.user_id == user_id,
                TransactionORM.type == type,
                TransactionORM.entity_type == entity_type,
                TransactionORM.is_installment.is_(False),
                # Accents are ignored on both sides (PostgreSQL unaccent extension, migration a9b8c7d6e5f4)
                func.unaccent(TransactionORM.description).ilike(
                    func.unaccent(pattern), escape=LIKE_ESCAPE
                ),
            )
            .subquery()
        )
        stmt = (
            select(TransactionORM)
            .join(ranked, ranked.c.id == TransactionORM.id)
            .where(ranked.c.rank == 1)
            .order_by(TransactionORM.transaction_date.desc(), TransactionORM.id.desc())
            .limit(limit)
        )
        return list((await self.db.execute(stmt)).unique().scalars().all())

    async def get_by_id(self, id: int, user_id: int) -> TransactionORM | None:
        stmt = select(TransactionORM).where(TransactionORM.id == id)
        stmt = stmt.where(TransactionORM.user_id == user_id)
        result = await self.db.execute(stmt)
        return result.scalars().first()

    async def update(self, id: int, obj_in: TransacaoUpdate, user_id: int) -> TransactionORM | None:
        trans = await self.get_by_id(id, user_id)
        if not trans:
            return None

        # 1) Se category_id ou category_name vierem, resolve/cria
        resolved_category_id = None
        if obj_in.category_id is not None or obj_in.category_name is not None:
            if obj_in.category_id is not None:
                categoria = await self.categoria_repo.get_by_id(obj_in.category_id, user_id)
                if not categoria:
                    raise ValidationError("Categoria não encontrada")
            else:
                categoria = await self.categoria_repo.get_by_nome_for_entity(
                    obj_in.category_name, obj_in.entity_type or trans.entity_type, user_id
                )
                if not categoria:
                    categoria = await self.categoria_repo.create(
                        user_id,
                        CategoriaCreate(
                            category_name=obj_in.category_name,
                            entity_type=obj_in.entity_type or trans.entity_type,
                            limit=0,
                            type=obj_in.type.value if obj_in.type else None,
                            subcategories=[],
                        ),
                    )
            resolved_category_id = categoria.id

        # 2) Se subcategory_id ou subcategory_name vierem, resolve/cria
        if obj_in.subcategory_id is not None or obj_in.subcategory_name is not None:
            cat_id_for_sub = resolved_category_id or trans.category_id
            if obj_in.subcategory_id is not None:
                sub = await self.subcategoria_repo.get_by_id(obj_in.subcategory_id, user_id)
                if not sub or sub.category_id != cat_id_for_sub:
                    raise ValidationError("Subcategoria inválida")
            else:
                sub = await self.subcategoria_repo.get_by_nome_and_categoria(
                    obj_in.subcategory_name, cat_id_for_sub, user_id
                )
                if not sub:
                    sub = await self.subcategoria_repo.create(
                        categoria_id=cat_id_for_sub,
                        user_id=user_id,
                        obj_in=SubcategoriaCreate(subcategory_name=obj_in.subcategory_name),
                    )
            trans.subcategory_id = sub.id

        # Set category_id after all validations pass
        if resolved_category_id is not None:
            trans.category_id = resolved_category_id

        # 3) Atualiza demais campos
        data = obj_in.model_dump(
            exclude_unset=True,
            exclude={"category_id", "category_name", "subcategory_id", "subcategory_name"},
        )
        field_map = {
            "amount": "amount",
            "description": "description",
            "installment_number": "installment_number",
            "total_installments": "total_installments",
            "is_installment": "is_installment",
            "transaction_date": "transaction_date",
            "type": "type",
            "entity_type": "entity_type",
            "payment_method": "payment_method",
        }
        for field, val in data.items():
            orm_field = field_map.get(field, field)
            setattr(trans, orm_field, val)

        try:
            await self.db.flush()
            await self.db.refresh(trans)
            return trans
        except IntegrityError as exc:
            raise ValidationError("Erro ao atualizar transação") from exc

    async def delete(self, id: int, user_id: int) -> TransactionORM | None:
        """Deletes the user's transaction (flush only; the unit of work commits)."""
        trans = await self.get_by_id(id, user_id)
        if not trans:
            return None
        await self.db.delete(trans)
        await self.db.flush()
        return trans

    async def check_duplicates(
        self, transaction_date: date, amount: float, user_id: int
    ) -> list[TransactionORM]:
        """Retorna transações existentes com a mesma data (ignorando hora) e valor."""

        start = datetime.combine(transaction_date, time.min)
        end = datetime.combine(transaction_date, time.max)
        stmt = select(TransactionORM).where(
            TransactionORM.transaction_date >= start,
            TransactionORM.transaction_date <= end,
            TransactionORM.amount == amount,
        )
        stmt = stmt.where(TransactionORM.user_id == user_id)
        result = await self.db.execute(stmt)
        return list(result.unique().scalars().all())

    async def existing_external_ids(
        self, user_id: int, source: str, external_ids: list[str]
    ) -> set[str]:
        """Provider ids (of ``source``) the user already has among ``external_ids``."""
        if not external_ids:
            return set()
        stmt = select(TransactionORM.external_id).where(
            TransactionORM.user_id == user_id,
            TransactionORM.external_source == source,
            TransactionORM.external_id.in_(external_ids),
        )
        return set((await self.db.execute(stmt)).scalars().all())

    async def first_unlinked_match(
        self, user_id: int, transaction_date: date, amount: float, description: str
    ) -> TransactionORM | None:
        """Oldest (lowest id) row of the user with no provider id and the same day, amount
        and description; used to adopt rows imported before provider ids were stored."""
        start = datetime.combine(transaction_date, time.min)
        end = datetime.combine(transaction_date, time.max)
        stmt = (
            select(TransactionORM)
            .where(
                TransactionORM.user_id == user_id,
                TransactionORM.external_id.is_(None),
                TransactionORM.transaction_date >= start,
                TransactionORM.transaction_date <= end,
                TransactionORM.amount == amount,
                TransactionORM.description == description,
            )
            .order_by(TransactionORM.id)
            .limit(1)
        )
        return (await self.db.execute(stmt)).unique().scalars().first()

    async def assign_random_banks(self, bank_codes: list[str], user_id: int) -> int:
        """Atribui um bank_code aleatório às transações sem bank_code usando SQL direto.

        Não faz commit: a unit of work do request é a dona da transação.
        """
        from sqlalchemy import text

        if not bank_codes:
            return 0

        # Single SQL statement using CTE + row_number() for random assignment
        stmt = text("""
            WITH banks AS (
                SELECT bank_code, row_number() OVER (ORDER BY random()) AS rn
                FROM UNNEST(:bank_codes::text[]) AS bank_code
            ), txs AS (
                SELECT id, row_number() OVER (ORDER BY id) AS rn
                FROM transacoes
                WHERE bank_code IS NULL AND user_id = :user_id
            )
            UPDATE transacoes t
            SET bank_code = b.bank_code
            FROM txs
            JOIN banks b ON txs.rn = b.rn
            WHERE t.id = txs.id
        """)

        params = {"bank_codes": bank_codes, "user_id": user_id}
        result = await self.db.execute(stmt, params)
        return result.rowcount

    async def create_batch_from_extract(
        self,
        transactions: list[dict],
        user_id: int,
    ) -> tuple[int, list[str]]:
        """
        Creates multiple transactions from extract in a single batch (flush only: the unit of
        work commits). Returns (created_count, errors_list).
        """
        created, errors = await self.create_batch_returning_rows(transactions, user_id)
        return len(created), errors

    async def create_batch_returning_rows(
        self,
        transactions: list[dict],
        user_id: int,
    ) -> tuple[list[TransactionORM], list[str]]:
        """Like ``create_batch_from_extract`` but returns the created rows (with ids).

        Returns (created_rows, errors_list); ``created_rows`` is empty when the insert fails.
        """
        log = log_database_operation(
            operation="batch_create",
            collection="transacoes",
            count=len(transactions),
            user_id=user_id,
        )

        # 1) Collect all unique category/subcategory resolutions needed
        # Subcategory-by-name keys embed the category cache key, so steps 3 and 4
        # look up exactly the same tuple.
        cat_keys = set()
        sub_keys = set()
        for t in transactions:
            cat_key = self._category_cache_key(t)
            if cat_key:
                cat_keys.add(cat_key)
            if t.get("subcategory_id"):
                sub_keys.add(("id", t["subcategory_id"]))
            elif t.get("subcategory_name") and cat_key:
                sub_keys.add(("name", t["subcategory_name"], cat_key))

        # 2) Resolve all categories
        cat_cache: dict[tuple, any] = {}
        for key in cat_keys:
            if key[0] == "id":
                cat = await self.categoria_repo.get_by_id(key[1], user_id)
            else:  # name
                cat = await self.categoria_repo.get_by_nome_and_entity_type(key[1], key[2], user_id)
                if not cat:
                    cat = await self.categoria_repo.create(
                        user_id,
                        CategoriaCreate(
                            category_name=key[1],
                            entity_type=key[2],
                            limit=0,
                            type=None,  # will be overridden per transaction
                            subcategories=[],
                        ),
                    )
            cat_cache[key] = cat

        # 3) Resolve all subcategories
        sub_cache: dict[tuple, any] = {}
        for key in sub_keys:
            sub = None
            if key[0] == "id":
                sub = await self.subcategoria_repo.get_by_id(key[1], user_id)
            else:  # name
                cat = cat_cache.get(key[2])
                if cat:
                    sub = await self.subcategoria_repo.get_by_nome_and_categoria(
                        key[1], cat.id, user_id
                    )
                    if not sub:
                        sub = await self.subcategoria_repo.create(
                            categoria_id=cat.id,
                            user_id=user_id,
                            obj_in=SubcategoriaCreate(subcategory_name=key[1]),
                        )
            sub_cache[key] = sub

        # 4) Build all TransactionORM objects
        all_instances = []
        errors = []

        for t in transactions:
            try:
                group_id = str(uuid4())
                cat_key = self._category_cache_key(t)
                cat = cat_cache[cat_key]

                sub_key = None
                if t.get("subcategory_id"):
                    sub_key = ("id", t["subcategory_id"])
                elif t.get("subcategory_name"):
                    sub_key = ("name", t["subcategory_name"], cat_key)
                sub = sub_cache.get(sub_key) if sub_key else None

                transaction_date = datetime.strptime(t["date"], "%d/%m/%Y")
                total_installments = t.get("total_installments")
                is_installment = t.get("is_installment", False)

                if total_installments and total_installments > 1:
                    # Create installments
                    valor_parcela = self._calculate_installment_amount(
                        t["amount"], total_installments
                    )
                    datas = self._generate_installment_dates(transaction_date, total_installments)
                    for i in range(total_installments):
                        inst = TransactionORM(
                            amount=valor_parcela,
                            description=f"{t['description']} - parcela {i + 1}/{total_installments}",
                            installment_number=i + 1,
                            total_installments=total_installments,
                            is_installment=True,
                            transaction_date=datas[i],
                            type=t["type"],
                            entity_type=t["entity_type"],
                            payment_method=t["payment_method"],
                            category_id=cat.id,
                            subcategory_id=sub.id if sub else None,
                            bank_code=t.get("bank_code"),
                            group_id=group_id,
                            user_id=user_id,
                        )
                        all_instances.append(inst)
                    self._adjust_last_installment(all_instances[-total_installments:], t["amount"])
                else:
                    inst = TransactionORM(
                        amount=t["amount"],
                        description=t["description"],
                        installment_number=1,
                        total_installments=1,
                        transaction_date=transaction_date,
                        type=t["type"],
                        entity_type=t["entity_type"],
                        payment_method=t["payment_method"],
                        category_id=cat.id,
                        subcategory_id=sub.id if sub else None,
                        bank_code=t.get("bank_code"),
                        external_id=t.get("external_id"),
                        external_source=t.get("external_source"),
                        group_id=group_id,
                        is_installment=is_installment,
                        user_id=user_id,
                    )
                    all_instances.append(inst)
            except (KeyError, ValueError, TypeError) as e:
                log.warning(f"Batch item skipped ({type(e).__name__}): {e}")
                errors.append(f"Erro ao preparar '{t.get('description', 'N/A')}': dados inválidos")

        # 5) Batch insert all: a savepoint keeps a failing insert from poisoning the request's
        # transaction, so the failure is reported in ``errors`` instead of aborting the request.
        if all_instances:
            try:
                async with self.db.begin_nested():
                    self.db.add_all(all_instances)
                    await self.db.flush()
                for inst in all_instances:
                    await self.db.refresh(inst)
                log.info(f"Batch created {len(all_instances)} transactions")
            except SQLAlchemyError as e:
                log.error(f"Batch insert failed: {e}")
                errors.append("Erro no commit em lote")
                return [], errors

        return all_instances, errors
