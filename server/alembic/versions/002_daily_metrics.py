"""daily_metrics for RS Rating + moving averages

Revision ID: 002
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "daily_metrics",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("asof_date", sa.Date(), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("rs_rating", sa.SmallInteger(), nullable=True),
        sa.Column("rs_raw", sa.Numeric(14, 8), nullable=True),
        sa.Column("ema_20", sa.Numeric(14, 4), nullable=True),
        sa.Column("ema_50", sa.Numeric(14, 4), nullable=True),
        sa.Column("sma_50", sa.Numeric(14, 4), nullable=True),
        sa.Column("sma_200", sa.Numeric(14, 4), nullable=True),
        sa.Column("peer_rank", sa.Integer(), nullable=True),
        sa.Column("peer_count", sa.Integer(), nullable=True),
        sa.Column("close", sa.Numeric(14, 4), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("asof_date", "symbol_id", name="uq_daily_metrics_asof_symbol"),
    )
    op.create_index("ix_daily_metrics_asof_date", "daily_metrics", ["asof_date"])
    op.create_index("ix_daily_metrics_asof_rs", "daily_metrics", ["asof_date", "rs_rating"])
    op.create_index("ix_daily_metrics_symbol_asof", "daily_metrics", ["symbol_id", "asof_date"])


def downgrade() -> None:
    op.drop_table("daily_metrics")
