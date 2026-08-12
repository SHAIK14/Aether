"""insider_trades — SEBI PIT Regulation 7 promoter/insider disclosures (NSE corporates-pit)

Revision ID: 016
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "016"
down_revision: Union[str, None] = "015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "insider_trades",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("nse_disclosure_id", sa.String(32), nullable=False),
        sa.Column("acquirer_name", sa.String(256), nullable=False),
        sa.Column("person_category", sa.String(64), nullable=True),
        sa.Column("transaction_type", sa.String(32), nullable=True),
        sa.Column("acq_mode", sa.String(64), nullable=True),
        sa.Column("security_type", sa.String(64), nullable=True),
        sa.Column("security_quantity", sa.Numeric(20, 2), nullable=True),
        sa.Column("security_value", sa.Numeric(20, 2), nullable=True),
        sa.Column("before_shares_no", sa.Numeric(20, 2), nullable=True),
        sa.Column("before_shares_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("after_shares_no", sa.Numeric(20, 2), nullable=True),
        sa.Column("after_shares_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("intimation_date", sa.Date(), nullable=False),
        sa.Column("filed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("xbrl_url", sa.String(500), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("nse_disclosure_id", name="uq_insider_trade_disclosure_id"),
    )
    op.create_index("ix_insider_trade_symbol_date", "insider_trades", ["symbol_id", "intimation_date"])
    op.create_index("ix_insider_trade_date", "insider_trades", ["intimation_date"])


def downgrade() -> None:
    op.drop_index("ix_insider_trade_date", table_name="insider_trades")
    op.drop_index("ix_insider_trade_symbol_date", table_name="insider_trades")
    op.drop_table("insider_trades")
