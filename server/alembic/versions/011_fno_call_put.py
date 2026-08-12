"""fno_daily: split options_oi into call_oi/put_oi for PCR

Revision ID: 011
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "011"
down_revision: Union[str, None] = "010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("fno_daily", sa.Column("call_oi", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("fno_daily", sa.Column("put_oi", sa.BigInteger(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("fno_daily", "put_oi")
    op.drop_column("fno_daily", "call_oi")
