"""Shariah screen: three statement inputs + the stored per-stock verdict.

fundamentals_period gains the balance-sheet / income lines the financial
screens need (receivables, interest income, short-term investments).
shariah_screen holds one row per stock so every list can filter with a join.

Revision ID: 026
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "026"
down_revision: Union[str, None] = "025"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INPUTS = ("receivables_cr", "interest_income_cr", "st_investments_cr")


def upgrade() -> None:
    for name in INPUTS:
        op.add_column("fundamentals_period", sa.Column(name, sa.Numeric(18, 2), nullable=True))
    op.create_table(
        "shariah_screen",
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("period_end", sa.Date(), nullable=True),
        # compliant | non_compliant | doubtful
        sa.Column("business_status", sa.String(16), nullable=False),
        sa.Column("business_reason", sa.String(160), nullable=True),
        sa.Column("tasis_status", sa.String(16), nullable=False),
        sa.Column("aaoifi_status", sa.String(16), nullable=False),
        sa.Column("debt_to_assets_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("interest_income_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("tasis_interest_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("liquid_to_assets_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("debt_to_mcap_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("cash_inv_to_mcap_pct", sa.Numeric(10, 2), nullable=True),
        sa.Column("computed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("shariah_screen")
    for name in reversed(INPUTS):
        op.drop_column("fundamentals_period", name)
