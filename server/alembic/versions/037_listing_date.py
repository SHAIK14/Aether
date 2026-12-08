"""symbols.listed_on: NSE listing date (EQUITY_L.csv "DATE OF LISTING"), for the IPO catalogue.

Revision ID: 037
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "037"
down_revision: Union[str, None] = "036"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("symbols", sa.Column("listed_on", sa.Date(), nullable=True))
    op.create_index("ix_symbols_listed_on", "symbols", ["listed_on"])


def downgrade() -> None:
    op.drop_index("ix_symbols_listed_on", table_name="symbols")
    op.drop_column("symbols", "listed_on")
