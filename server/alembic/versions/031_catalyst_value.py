"""catalysts.value_cr: the rupee value stated in an order filing or headline.

Revision ID: 031
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "031"
down_revision: Union[str, None] = "030"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("catalysts", sa.Column("value_cr", sa.Numeric(14, 2), nullable=True))
    # Where the value came from: text | news | pdf, or none = PDF read, no amount in it.
    op.add_column("catalysts", sa.Column("value_src", sa.String(8), nullable=True))


def downgrade() -> None:
    op.drop_column("catalysts", "value_src")
    op.drop_column("catalysts", "value_cr")
