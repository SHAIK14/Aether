"""Add Yahoo fundamentals columns to symbol_meta (mcap, shares, ratios)

Revision ID: 003
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "003"
down_revision: Union[str, None] = "002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("symbol_meta", sa.Column("market_cap_cr", sa.Numeric(18, 2), nullable=True))
    op.add_column("symbol_meta", sa.Column("shares_outstanding", sa.BigInteger(), nullable=True))
    op.add_column("symbol_meta", sa.Column("float_shares", sa.BigInteger(), nullable=True))
    op.add_column("symbol_meta", sa.Column("enterprise_value_cr", sa.Numeric(18, 2), nullable=True))
    op.add_column("symbol_meta", sa.Column("trailing_pe", sa.Numeric(14, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("forward_pe", sa.Numeric(14, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("price_to_book", sa.Numeric(14, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("dividend_yield", sa.Numeric(10, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("beta", sa.Numeric(10, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("yahoo_sector", sa.String(128), nullable=True))
    op.add_column("symbol_meta", sa.Column("yahoo_industry", sa.String(128), nullable=True))
    op.add_column("symbol_meta", sa.Column("fundamentals_source", sa.String(32), nullable=True))
    op.add_column(
        "symbol_meta",
        sa.Column("fundamentals_asof", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_symbol_meta_market_cap_cr", "symbol_meta", ["market_cap_cr"])


def downgrade() -> None:
    op.drop_index("ix_symbol_meta_market_cap_cr", table_name="symbol_meta")
    op.drop_column("symbol_meta", "fundamentals_asof")
    op.drop_column("symbol_meta", "fundamentals_source")
    op.drop_column("symbol_meta", "yahoo_industry")
    op.drop_column("symbol_meta", "yahoo_sector")
    op.drop_column("symbol_meta", "beta")
    op.drop_column("symbol_meta", "dividend_yield")
    op.drop_column("symbol_meta", "price_to_book")
    op.drop_column("symbol_meta", "forward_pe")
    op.drop_column("symbol_meta", "trailing_pe")
    op.drop_column("symbol_meta", "enterprise_value_cr")
    op.drop_column("symbol_meta", "float_shares")
    op.drop_column("symbol_meta", "shares_outstanding")
    op.drop_column("symbol_meta", "market_cap_cr")
