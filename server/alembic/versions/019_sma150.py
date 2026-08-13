"""daily_metrics: add sma_150 (needed for Minervini Trend Template)

Revision ID: 019
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "019"
down_revision: Union[str, None] = "018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("daily_metrics", sa.Column("sma_150", sa.Numeric(14, 4), nullable=True))


def downgrade() -> None:
    op.drop_column("daily_metrics", "sma_150")
