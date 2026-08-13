"""daily_metrics: add ATR14 + pattern-detection flags (No-Demand/No-Supply,
Pocket Pivot, Buyable Gap-Up, Bollinger Band Squeeze)

Revision ID: 021
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "021"
down_revision: Union[str, None] = "020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("daily_metrics", sa.Column("atr14", sa.Numeric(14, 4), nullable=True))
    op.add_column("daily_metrics", sa.Column("no_demand", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("no_supply", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("pocket_pivot", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("buyable_gap_up", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("bb_width_pct", sa.Numeric(10, 4), nullable=True))
    op.add_column("daily_metrics", sa.Column("bb_squeeze", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_metrics", "bb_squeeze")
    op.drop_column("daily_metrics", "bb_width_pct")
    op.drop_column("daily_metrics", "buyable_gap_up")
    op.drop_column("daily_metrics", "pocket_pivot")
    op.drop_column("daily_metrics", "no_supply")
    op.drop_column("daily_metrics", "no_demand")
    op.drop_column("daily_metrics", "atr14")
