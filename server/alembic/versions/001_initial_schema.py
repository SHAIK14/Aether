"""Initial schema

Revision ID: 001
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "symbols",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("name", sa.String(256), nullable=False),
        sa.Column("isin", sa.String(16), nullable=True),
        sa.Column("series", sa.String(8), nullable=False, server_default="EQ"),
        sa.Column("kite_instrument_token", sa.BigInteger(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("symbol"),
    )
    op.create_index("ix_symbols_symbol", "symbols", ["symbol"])
    op.create_index("ix_symbols_isin", "symbols", ["isin"])

    op.create_table(
        "symbol_meta",
        sa.Column("symbol_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("sector", sa.String(128), nullable=True),
        sa.Column("industry", sa.String(128), nullable=True),
        sa.Column("source", sa.String(64), nullable=False, server_default="tradingview"),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_symbol_meta_sector", "symbol_meta", ["sector"])
    op.create_index("ix_symbol_meta_industry", "symbol_meta", ["industry"])

    op.create_table(
        "daily_prices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("trading_date", sa.Date(), nullable=False),
        sa.Column("symbol_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False),
        sa.Column("open", sa.Numeric(14, 4), nullable=False),
        sa.Column("high", sa.Numeric(14, 4), nullable=False),
        sa.Column("low", sa.Numeric(14, 4), nullable=False),
        sa.Column("close", sa.Numeric(14, 4), nullable=False),
        sa.Column("volume", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("prev_close", sa.Numeric(14, 4), nullable=True),
        sa.Column("change_pct", sa.Numeric(8, 4), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("trading_date", "symbol_id", name="uq_daily_prices_date_symbol"),
    )
    op.create_index("ix_daily_prices_trading_date", "daily_prices", ["trading_date"])
    op.create_index("ix_daily_prices_date_change", "daily_prices", ["trading_date", "change_pct"])
    op.create_index("ix_daily_prices_symbol_date", "daily_prices", ["symbol_id", "trading_date"])

    op.create_table(
        "sync_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("job_type", sa.String(32), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("records_processed", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
    )
    op.create_index("ix_sync_runs_type_status", "sync_runs", ["job_type", "status"])


def downgrade() -> None:
    op.drop_table("sync_runs")
    op.drop_table("daily_prices")
    op.drop_table("symbol_meta")
    op.drop_table("symbols")
