"""signal_history: compact daily signal row per stock, 2020 onward.

daily_metrics keeps only the last 30 sessions (wide rows). This table keeps
the few fields worth studying over years in ~60 bytes a row: RS, 1-month RS,
RS change, extension, burst count and a bit-flag word. Forward returns are not
stored; studies join daily_prices at read time.

Revision ID: 027
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "027"
down_revision: Union[str, None] = "026"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "signal_history",
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("d", sa.Date(), nullable=False),
        sa.Column("rs", sa.SmallInteger(), nullable=False),
        sa.Column("rs_1m", sa.SmallInteger(), nullable=True),
        sa.Column("rs_chg_1m", sa.SmallInteger(), nullable=True),
        # (close - SMA50) / ATR14, times 10, clamped to smallint.
        sa.Column("ext_atr_x10", sa.SmallInteger(), nullable=True),
        sa.Column("bursts_3m", sa.SmallInteger(), nullable=True),
        # Bit flags -- see signal_history.py FLAGS.
        sa.Column("flags", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.PrimaryKeyConstraint("symbol_id", "d", name="pk_signal_history"),
    )
    # Rows arrive in date order, so a block-range index stays tiny and still
    # prunes date-window scans.
    op.create_index("ix_signal_history_d_brin", "signal_history", ["d"], postgresql_using="brin")


def downgrade() -> None:
    op.drop_index("ix_signal_history_d_brin", table_name="signal_history")
    op.drop_table("signal_history")
