"""shareholding_period (NSE SHP: promoter/FII/DII/pledge, historized)

Revision ID: 010
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "010"
down_revision: Union[str, None] = "009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "shareholding_period",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("broadcast_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("promoter_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("promoter_pledge_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("fii_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("dii_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("public_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("non_institutions_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("xbrl_url", sa.String(500), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("symbol_id", "period_end", name="uq_shp_symbol_period"),
    )
    op.create_index("ix_shp_symbol_period", "shareholding_period", ["symbol_id", "period_end"])


def downgrade() -> None:
    op.drop_index("ix_shp_symbol_period", table_name="shareholding_period")
    op.drop_table("shareholding_period")
