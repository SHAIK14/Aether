"""fundamentals_period: quarterly/annual statement line items

Revision ID: 004
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "004"
down_revision: Union[str, None] = "003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "fundamentals_period",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("period_type", sa.String(1), nullable=False),  # Q | Y
        sa.Column("fiscal_quarter", sa.String(2), nullable=True),  # Q1–Q4 India FY
        sa.Column("sales_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("operating_profit_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("ebit_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("ebitda_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("pat_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("eps_basic", sa.Numeric(14, 4), nullable=True),
        sa.Column("eps_diluted", sa.Numeric(14, 4), nullable=True),
        sa.Column("equity_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("total_debt_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("total_assets_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("cash_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("cfo_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("capex_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("source", sa.String(32), nullable=False, server_default="yahoo"),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "symbol_id",
            "period_end",
            "period_type",
            "source",
            name="uq_fundamentals_period_sym_end_type_src",
        ),
    )
    op.create_index(
        "ix_fundamentals_period_symbol_end",
        "fundamentals_period",
        ["symbol_id", "period_end"],
    )
    op.create_index("ix_fundamentals_period_end", "fundamentals_period", ["period_end"])


def downgrade() -> None:
    op.drop_index("ix_fundamentals_period_end", table_name="fundamentals_period")
    op.drop_index("ix_fundamentals_period_symbol_end", table_name="fundamentals_period")
    op.drop_table("fundamentals_period")
