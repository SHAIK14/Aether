"""stock_events (sparse price-event history) + fuel/early-leader metrics.

Events are derived from daily_prices, so they are stored sparsely (one row per
burst / gap / new-high day) instead of keeping a full daily signal history --
about 200k rows for 2020 onward, which fits a 1 GB database.

Also drops ix_daily_prices_trading_date: the primary key already leads with
trading_date, so the index was a redundant ~20 MB.

Revision ID: 025
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "025"
down_revision: Union[str, None] = "024"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

METRIC_COLUMNS = (
    ("rs_1m", sa.SmallInteger()),
    ("rs_chg_1m", sa.SmallInteger()),
    ("rs_line_high", sa.Boolean()),
    ("rs_line_leads", sa.Boolean()),
    ("ext_atr", sa.Numeric(8, 2)),
    ("bursts_3m", sa.SmallInteger()),
    ("days_since_burst", sa.SmallInteger()),
    ("run_pct", sa.Numeric(10, 2)),
    ("down_capture", sa.Numeric(8, 2)),
)


def upgrade() -> None:
    op.create_table(
        "stock_events",
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("event_date", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("value", sa.Numeric(10, 2), nullable=True),
        sa.PrimaryKeyConstraint("symbol_id", "event_date", "kind", name="pk_stock_events"),
    )
    op.create_index("ix_stock_events_date_kind", "stock_events", ["event_date", "kind"])
    for name, type_ in METRIC_COLUMNS:
        op.add_column("daily_metrics", sa.Column(name, type_, nullable=True))
    op.drop_index("ix_daily_prices_trading_date", table_name="daily_prices")


def downgrade() -> None:
    op.create_index("ix_daily_prices_trading_date", "daily_prices", ["trading_date"])
    for name, _ in reversed(METRIC_COLUMNS):
        op.drop_column("daily_metrics", name)
    op.drop_index("ix_stock_events_date_kind", table_name="stock_events")
    op.drop_table("stock_events")
