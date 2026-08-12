"""fno_daily: in_ban flag (NSE MWPL ban period)

Revision ID: 013
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "013"
down_revision: Union[str, None] = "012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("fno_daily", sa.Column("in_ban", sa.Boolean(), nullable=False, server_default="false"))


def downgrade() -> None:
    op.drop_column("fno_daily", "in_ban")
