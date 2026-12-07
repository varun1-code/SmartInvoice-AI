
"""add extracted invoice number

Revision ID: 9d4e9b718b39
Revises: 936577ab113e
Create Date: 2026-12-06 19:59:38.528049
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9d4e9b718b39'
down_revision: Union[str, Sequence[str], None] = '936577ab113e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "invoices",
        sa.Column(
            "extracted_invoice_number",
            sa.String(length=100),
            nullable=True
        )
    )


def downgrade() -> None:
    op.drop_column(
        "invoices",
        "extracted_invoice_number"
    )
