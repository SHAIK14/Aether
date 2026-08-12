"""board_meetings — NSE prior intimation of results dates (upcoming earnings)

Revision ID: 012
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "012"
down_revision: Union[str, None] = "011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "board_meetings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("meeting_date", sa.Date(), nullable=False),
        sa.Column("purpose", sa.String(256), nullable=False),
        sa.Column("announced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attachment_url", sa.String(500), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("symbol_id", "meeting_date", name="uq_board_meeting_symbol_date"),
    )
    op.create_index("ix_board_meeting_date", "board_meetings", ["meeting_date"])


def downgrade() -> None:
    op.drop_index("ix_board_meeting_date", table_name="board_meetings")
    op.drop_table("board_meetings")
