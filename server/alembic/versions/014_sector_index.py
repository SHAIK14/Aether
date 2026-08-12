"""sector_index_daily — equal-weight NSE-sector + Nifty500-benchmark synthetic index

Revision ID: 014
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "014"
down_revision: Union[str, None] = "013"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sector_index_daily",
        sa.Column("sector", sa.String(128), primary_key=True),
        sa.Column("trading_date", sa.Date(), primary_key=True),
        sa.Column("index_value", sa.Numeric(18, 6), nullable=False),
        sa.Column("member_count", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("sector", "trading_date", name="uq_sector_index_sector_date"),
    )
    op.create_index("ix_sector_index_date", "sector_index_daily", ["trading_date"])


def downgrade() -> None:
    op.drop_index("ix_sector_index_date", table_name="sector_index_daily")
    op.drop_table("sector_index_daily")
