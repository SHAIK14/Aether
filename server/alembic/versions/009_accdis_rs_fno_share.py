"""acc_dis · rs-line support · fno_oi · shareholding fields · corp cash/issue

Revision ID: 009
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "009"
down_revision: Union[str, None] = "008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("daily_metrics", sa.Column("acc_dis", sa.String(length=1), nullable=True))
    op.add_column("daily_metrics", sa.Column("acc_dis_ratio", sa.Numeric(8, 4), nullable=True))

    op.add_column("corp_actions", sa.Column("cash_amount", sa.Numeric(18, 6), nullable=True))
    op.add_column("corp_actions", sa.Column("issue_price", sa.Numeric(18, 6), nullable=True))

    op.add_column("symbol_meta", sa.Column("held_insiders_pct", sa.Numeric(8, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("held_institutions_pct", sa.Numeric(8, 4), nullable=True))
    op.add_column("symbol_meta", sa.Column("is_fno", sa.Boolean(), nullable=False, server_default="false"))

    op.create_table(
        "fno_daily",
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("futures_oi", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("options_oi", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("total_oi", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("futures_oi_chg", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("options_oi_chg", sa.BigInteger(), nullable=False, server_default="0"),
        sa.PrimaryKeyConstraint("trade_date", "symbol_id", name="pk_fno_daily"),
        sa.UniqueConstraint("trade_date", "symbol", name="uq_fno_daily_date_symbol"),
    )
    op.create_index("ix_fno_daily_symbol_date", "fno_daily", ["symbol", "trade_date"])


def downgrade() -> None:
    op.drop_index("ix_fno_daily_symbol_date", table_name="fno_daily")
    op.drop_table("fno_daily")
    op.drop_column("symbol_meta", "is_fno")
    op.drop_column("symbol_meta", "held_institutions_pct")
    op.drop_column("symbol_meta", "held_insiders_pct")
    op.drop_column("corp_actions", "issue_price")
    op.drop_column("corp_actions", "cash_amount")
    op.drop_column("daily_metrics", "acc_dis_ratio")
    op.drop_column("daily_metrics", "acc_dis")
