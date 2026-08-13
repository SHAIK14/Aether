"""daily_metrics: add updown_vol_ratio_50 (IBD-style 50-session up/down volume ratio)

Revision ID: 020
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "020"
down_revision: Union[str, None] = "019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("daily_metrics", sa.Column("updown_vol_ratio_50", sa.Numeric(10, 4), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_metrics", "updown_vol_ratio_50")
