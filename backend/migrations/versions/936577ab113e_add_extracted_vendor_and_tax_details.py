"""add extracted vendor and tax details

Revision ID: 936577ab113e
Revises: aa7784e2e5ae
Create Date: 2026-12-06 18:59:51.802076

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '936577ab113e'
down_revision: Union[str, Sequence[str], None] = 'aa7784e2e5ae'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""

    op.add_column(
        'invoices',
        sa.Column('extracted_vendor_name', sa.String(length=255), nullable=True)
    )

    op.add_column(
        'invoices',
        sa.Column('extracted_vendor_gstin', sa.String(length=15), nullable=True)
    )

    op.add_column(
        'invoices',
        sa.Column('cgst_amount', sa.Numeric(12, 2), nullable=True)
    )

    op.add_column(
        'invoices',
        sa.Column('sgst_amount', sa.Numeric(12, 2), nullable=True)
    )

    op.add_column(
        'invoices',
        sa.Column('igst_amount', sa.Numeric(12, 2), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""

    op.drop_column('invoices', 'igst_amount')
    op.drop_column('invoices', 'sgst_amount')
    op.drop_column('invoices', 'cgst_amount')
    op.drop_column('invoices', 'extracted_vendor_gstin')
    op.drop_column('invoices', 'extracted_vendor_name')
