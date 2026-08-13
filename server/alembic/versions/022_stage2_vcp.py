"""daily_metrics: add Weinstein Stage 2 (sma150_rising), real VCP contraction
detection (vcp_contractions/vcp_ready), and O'Neil base-breakout transition
(stage2_breakout_recent/stage2_days_since)

Revision ID: 022
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "022"
down_revision: Union[str, None] = "021"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("daily_metrics", sa.Column("sma150_rising", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("vcp_contractions", sa.Integer(), nullable=True))
    op.add_column("daily_metrics", sa.Column("vcp_ready", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("stage2_breakout_recent", sa.Boolean(), nullable=True))
    op.add_column("daily_metrics", sa.Column("stage2_days_since", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_metrics", "stage2_days_since")
    op.drop_column("daily_metrics", "stage2_breakout_recent")
    op.drop_column("daily_metrics", "vcp_ready")
    op.drop_column("daily_metrics", "vcp_contractions")
    op.drop_column("daily_metrics", "sma150_rising")
