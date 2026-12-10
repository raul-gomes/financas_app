"""enable the unaccent extension (accent-insensitive description suggestions)

Revision ID: a9b8c7d6e5f4
Revises: c5d6e7f8a9b0
Create Date: 2026-12-10 12:00:00.000000

"""
from alembic import op


# revision identifiers, used by Alembic.
revision = "a9b8c7d6e5f4"
down_revision = "c5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # unaccent is a trusted extension (PostgreSQL 13+): the database owner can create it.
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")


def downgrade() -> None:
    op.execute("DROP EXTENSION IF EXISTS unaccent")
