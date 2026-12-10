"""create investment portfolio tables

Revision ID: d7e8f9a0b1c2
Revises: a9b8c7d6e5f4
Create Date: 2026-12-09

User data: investment_assets, investment_movements, investment_cash_movements.
Public market data (written by the midnight job): market_quotes, index_rates, market_assets.
See docs/plano_investimentos.md.
"""

import sqlalchemy as sa
from alembic import op

revision = "d7e8f9a0b1c2"
down_revision = "a9b8c7d6e5f4"
branch_labels = None
depends_on = None

MONEY = sa.Numeric(18, 2)
UNITS = sa.Numeric(20, 8)


def upgrade() -> None:
    op.create_table(
        "investment_assets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("ticker", sa.String(32), nullable=True),
        sa.Column("bank_code", sa.String(16), nullable=False),
        sa.Column("indexer", sa.String(16), nullable=True),
        sa.Column("rate", sa.Numeric(10, 4), nullable=True),
        sa.Column("maturity_date", sa.Date(), nullable=True),
        sa.Column("currency", sa.String(3), nullable=False, server_default="BRL"),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_index("ix_investment_assets_user_id", "investment_assets", ["user_id"])

    op.create_table(
        "investment_movements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "asset_id",
            sa.Integer(),
            sa.ForeignKey("investment_assets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("source", sa.String(16), nullable=True),
        sa.Column("automatic", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("closes", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("quantity", UNITS, nullable=True),
        sa.Column("unit_price", UNITS, nullable=True),
        sa.Column("amount", MONEY, nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_index("ix_investment_movements_asset_id", "investment_movements", ["asset_id"])
    op.create_index(
        "ix_investment_movements_user_date", "investment_movements", ["user_id", "date"]
    )

    op.create_table(
        "investment_cash_movements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("bank_code", sa.String(16), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("delta", MONEY, nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_index(
        "ix_investment_cash_user_bank", "investment_cash_movements", ["user_id", "bank_code"]
    )

    op.create_table(
        "market_quotes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("price", UNITS, nullable=False),
        sa.UniqueConstraint("source", "symbol", "date", name="uq_market_quotes_source_symbol_date"),
    )

    op.create_table(
        "index_rates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("series", sa.String(16), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("value", sa.Numeric(12, 8), nullable=False),
        sa.UniqueConstraint("series", "date", name="uq_index_rates_series_date"),
    )

    op.create_table(
        "market_assets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("maturity_date", sa.Date(), nullable=True),
        sa.Column("last_price", UNITS, nullable=True),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now()),
        sa.UniqueConstraint("source", "symbol", name="uq_market_assets_source_symbol"),
    )


def downgrade() -> None:
    op.drop_table("market_assets")
    op.drop_table("index_rates")
    op.drop_table("market_quotes")
    op.drop_index("ix_investment_cash_user_bank", table_name="investment_cash_movements")
    op.drop_table("investment_cash_movements")
    op.drop_index("ix_investment_movements_user_date", table_name="investment_movements")
    op.drop_index("ix_investment_movements_asset_id", table_name="investment_movements")
    op.drop_table("investment_movements")
    op.drop_index("ix_investment_assets_user_id", table_name="investment_assets")
    op.drop_table("investment_assets")
