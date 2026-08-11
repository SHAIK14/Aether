"""NSE index closes + constituent membership

Revision ID: 006
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "market_indices",
        sa.Column("code", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(256), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="thematic"),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "index_prices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), sa.ForeignKey("market_indices.code", ondelete="CASCADE"), nullable=False),
        sa.Column("trading_date", sa.Date(), nullable=False),
        sa.Column("open", sa.Numeric(14, 4), nullable=True),
        sa.Column("high", sa.Numeric(14, 4), nullable=True),
        sa.Column("low", sa.Numeric(14, 4), nullable=True),
        sa.Column("close", sa.Numeric(14, 4), nullable=False),
        sa.Column("change_pct", sa.Numeric(10, 4), nullable=True),
        sa.Column("volume", sa.BigInteger(), nullable=True),
        sa.Column("turnover_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("pe", sa.Numeric(14, 4), nullable=True),
        sa.Column("pb", sa.Numeric(14, 4), nullable=True),
        sa.UniqueConstraint("trading_date", "code", name="uq_index_prices_date_code"),
    )
    op.create_index("ix_index_prices_date", "index_prices", ["trading_date"])
    op.create_index("ix_index_prices_code_date", "index_prices", ["code", "trading_date"])
    op.create_table(
        "index_members",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), sa.ForeignKey("market_indices.code", ondelete="CASCADE"), nullable=False),
        sa.Column("symbol_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False),
        sa.Column("asof", sa.Date(), nullable=False),
        sa.UniqueConstraint("code", "symbol_id", name="uq_index_members_code_symbol"),
    )
    op.create_index("ix_index_members_symbol", "index_members", ["symbol_id"])


def downgrade() -> None:
    op.drop_index("ix_index_members_symbol", table_name="index_members")
    op.drop_table("index_members")
    op.drop_index("ix_index_prices_code_date", table_name="index_prices")
    op.drop_index("ix_index_prices_date", table_name="index_prices")
    op.drop_table("index_prices")
    op.drop_table("market_indices")
