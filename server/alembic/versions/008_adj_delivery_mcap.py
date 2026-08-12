"""adj_factor + delivery on daily_prices · corp_actions

Revision ID: 008
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "008"
down_revision: Union[str, None] = "007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "daily_prices",
        sa.Column("adj_factor", sa.Numeric(18, 10), nullable=False, server_default="1"),
    )
    op.add_column("daily_prices", sa.Column("delivery_qty", sa.BigInteger(), nullable=True))
    op.add_column("daily_prices", sa.Column("delivery_pct", sa.Numeric(8, 4), nullable=True))

    op.create_table(
        "corp_actions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("ex_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("ratio_num", sa.Numeric(18, 6), nullable=True),
        sa.Column("ratio_den", sa.Numeric(18, 6), nullable=True),
        sa.Column("face_from", sa.Numeric(18, 6), nullable=True),
        sa.Column("face_to", sa.Numeric(18, 6), nullable=True),
        sa.Column("price_factor", sa.Numeric(18, 10), nullable=False),
        sa.Column("raw_subject", sa.Text(), nullable=True),
        sa.Column("source", sa.String(32), nullable=False, server_default="tej"),
        sa.UniqueConstraint("symbol", "ex_date", "kind", "raw_subject", name="uq_corp_actions_row"),
    )
    op.create_index("ix_corp_actions_symbol_ex", "corp_actions", ["symbol", "ex_date"])
    op.create_index("ix_corp_actions_ex", "corp_actions", ["ex_date"])

    op.add_column(
        "symbol_meta",
        sa.Column("issued_shares", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        "symbol_meta",
        sa.Column("nse_mcap_cr", sa.Numeric(18, 2), nullable=True),
    )
    op.add_column(
        "symbol_meta",
        sa.Column("mcap_divergence_pct", sa.Numeric(10, 4), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("symbol_meta", "mcap_divergence_pct")
    op.drop_column("symbol_meta", "nse_mcap_cr")
    op.drop_column("symbol_meta", "issued_shares")
    op.drop_index("ix_corp_actions_ex", table_name="corp_actions")
    op.drop_index("ix_corp_actions_symbol_ex", table_name="corp_actions")
    op.drop_table("corp_actions")
    op.drop_column("daily_prices", "delivery_pct")
    op.drop_column("daily_prices", "delivery_qty")
    op.drop_column("daily_prices", "adj_factor")
