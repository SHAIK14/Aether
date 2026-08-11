"""Track processed NSE result XBRL URLs

Revision ID: 005
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "005"
down_revision: Union[str, None] = "004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "nse_filings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("xbrl_url", sa.Text(), nullable=False),
        sa.Column("seq_number", sa.String(32), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column("broadcast_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consolidated", sa.Boolean(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="ok"),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("xbrl_url", name="uq_nse_filings_xbrl_url"),
    )
    op.create_index("ix_nse_filings_symbol", "nse_filings", ["symbol"])
    op.create_index("ix_nse_filings_broadcast", "nse_filings", ["broadcast_at"])


def downgrade() -> None:
    op.drop_index("ix_nse_filings_broadcast", table_name="nse_filings")
    op.drop_index("ix_nse_filings_symbol", table_name="nse_filings")
    op.drop_table("nse_filings")
