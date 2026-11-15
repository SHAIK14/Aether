"""catalysts: tagged NSE corporate announcements (the "why" behind a move).

Revision ID: 029
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "029"
down_revision: Union[str, None] = "028"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "catalysts",
        # NSE seq_id when present, else a hash of symbol + time + category.
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("event_date", sa.Date(), nullable=False),
        sa.Column("event_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tag", sa.String(16), nullable=False),
        sa.Column("nse_desc", sa.String(160), nullable=False),
        sa.Column("title", sa.String(500), nullable=True),
        sa.Column("url", sa.Text(), nullable=True),
    )
    op.create_index("ix_catalysts_symbol_date", "catalysts", ["symbol_id", "event_date"])
    op.create_index("ix_catalysts_date_tag", "catalysts", ["event_date", "tag"])


def downgrade() -> None:
    op.drop_index("ix_catalysts_date_tag", table_name="catalysts")
    op.drop_index("ix_catalysts_symbol_date", table_name="catalysts")
    op.drop_table("catalysts")
