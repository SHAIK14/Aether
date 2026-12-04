"""Option chains from the NSE F&O bhavcopy, with IV and Greeks we compute ourselves.

option_chain: per strike, the two nearest expiries (stocks and index options), kept
for about 90 days. option_daily: one row per underlying per day (ATM IV, straddle,
expected move, walls, gamma), kept for good so IV history and IV rank build up.

Revision ID: 035
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "035"
down_revision: Union[str, None] = "034"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "option_chain",
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("expiry", sa.Date(), nullable=False),
        sa.Column("strike", sa.Numeric(12, 2), nullable=False),
        sa.Column("opt", sa.String(2), nullable=False),
        sa.Column("close", sa.Numeric(12, 2)),
        sa.Column("settle", sa.Numeric(12, 2)),
        sa.Column("oi", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("oi_chg", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("volume", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("underlying", sa.Numeric(14, 2)),
        sa.Column("lot", sa.Integer()),
        sa.Column("iv", sa.Float()),
        sa.Column("delta", sa.Float()),
        sa.Column("gamma", sa.Float()),
        sa.PrimaryKeyConstraint("trade_date", "symbol", "expiry", "strike", "opt", name="pk_option_chain"),
    )
    op.create_index("ix_option_chain_symbol_date", "option_chain", ["symbol", "trade_date"])
    op.create_table(
        "option_daily",
        sa.Column("trade_date", sa.Date(), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("spot", sa.Numeric(14, 2)),
        sa.Column("expiry", sa.Date()),
        sa.Column("dte", sa.Integer()),
        sa.Column("atm_strike", sa.Numeric(12, 2)),
        sa.Column("atm_iv", sa.Float()),
        sa.Column("straddle", sa.Numeric(12, 2)),
        sa.Column("call_wall", sa.Numeric(12, 2)),
        sa.Column("put_wall", sa.Numeric(12, 2)),
        sa.Column("gamma_strike", sa.Numeric(12, 2)),
        sa.Column("net_gex_cr", sa.Float()),
        sa.Column("pcr", sa.Float()),
        sa.Column("max_pain", sa.Numeric(12, 2)),
        sa.PrimaryKeyConstraint("trade_date", "symbol", name="pk_option_daily"),
    )
    op.create_index("ix_option_daily_symbol_date", "option_daily", ["symbol", "trade_date"])


def downgrade() -> None:
    op.drop_table("option_daily")
    op.drop_table("option_chain")
