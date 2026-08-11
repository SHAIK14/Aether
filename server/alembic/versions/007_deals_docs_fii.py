"""Bulk/block deals, corp documents, FII/DII daily

Revision ID: 007
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "007"
down_revision: Union[str, None] = "006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "smart_deals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("client_name", sa.String(256), nullable=False),
        sa.Column("side", sa.String(8), nullable=False),
        sa.Column("qty", sa.BigInteger(), nullable=False),
        sa.Column("price", sa.Numeric(14, 4), nullable=False),
        sa.Column("value_cr", sa.Numeric(18, 4), nullable=False),
        sa.Column("hft", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.UniqueConstraint(
            "trade_date",
            "kind",
            "symbol",
            "client_name",
            "side",
            "qty",
            "price",
            name="uq_smart_deals_row",
        ),
    )
    op.create_index("ix_smart_deals_date_kind", "smart_deals", ["trade_date", "kind"])
    op.create_index("ix_smart_deals_symbol_date", "smart_deals", ["symbol", "trade_date"])

    op.create_table(
        "corp_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("broadcast_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("nse_url", sa.Text(), nullable=False),
        sa.Column("join_url", sa.Text(), nullable=True),
        sa.Column("seq_id", sa.String(32), nullable=True),
        sa.UniqueConstraint("nse_url", name="uq_corp_documents_nse_url"),
    )
    op.create_index("ix_corp_documents_symbol", "corp_documents", ["symbol"])
    op.create_index("ix_corp_documents_broadcast", "corp_documents", ["broadcast_at"])
    op.create_index("ix_corp_documents_kind", "corp_documents", ["kind"])

    op.create_table(
        "fii_daily",
        sa.Column("trade_date", sa.Date(), primary_key=True),
        sa.Column("fii_buy_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("fii_sell_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("fii_net_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("dii_buy_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("dii_sell_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("dii_net_cr", sa.Numeric(18, 2), nullable=True),
        sa.Column("provisional", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("source", sa.String(32), nullable=False, server_default="nse"),
    )


def downgrade() -> None:
    op.drop_table("fii_daily")
    op.drop_index("ix_corp_documents_kind", table_name="corp_documents")
    op.drop_index("ix_corp_documents_broadcast", table_name="corp_documents")
    op.drop_index("ix_corp_documents_symbol", table_name="corp_documents")
    op.drop_table("corp_documents")
    op.drop_index("ix_smart_deals_symbol_date", table_name="smart_deals")
    op.drop_index("ix_smart_deals_date_kind", table_name="smart_deals")
    op.drop_table("smart_deals")
