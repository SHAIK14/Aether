"""shareholding_period: add fii_holder_count, dii_holder_count

Revision ID: 018
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "018"
down_revision: Union[str, None] = "017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("shareholding_period", sa.Column("fii_holder_count", sa.Integer(), nullable=True))
    op.add_column("shareholding_period", sa.Column("dii_holder_count", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("shareholding_period", "dii_holder_count")
    op.drop_column("shareholding_period", "fii_holder_count")
