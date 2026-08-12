"""fno_daily: add rollover_pct, max_pain_strike, max_pain_expiry

Revision ID: 017
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "017"
down_revision: Union[str, None] = "016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("fno_daily", sa.Column("rollover_pct", sa.Numeric(6, 2), nullable=True))
    op.add_column("fno_daily", sa.Column("max_pain_strike", sa.Numeric(12, 2), nullable=True))
    op.add_column("fno_daily", sa.Column("max_pain_expiry", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("fno_daily", "max_pain_expiry")
    op.drop_column("fno_daily", "max_pain_strike")
    op.drop_column("fno_daily", "rollover_pct")
