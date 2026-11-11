"""Reduce daily price write/index overhead and repair impossible signal dates.

Revision ID: 024
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "024"
down_revision: Union[str, None] = "023"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # No table references the surrogate UUID. The natural key is already the
    # ingest conflict target and is sufficient as the fact-table primary key.
    op.drop_constraint("daily_prices_pkey", "daily_prices", type_="primary")
    op.drop_column("daily_prices", "id")
    op.drop_constraint("uq_daily_prices_date_symbol", "daily_prices", type_="unique")
    op.create_primary_key(
        "uq_daily_prices_date_symbol",
        "daily_prices",
        ["trading_date", "symbol_id"],
    )

    # NSE occasionally publishes a malformed intimation year while the filing
    # timestamp remains correct. Keep the filing and repair only clear outliers.
    op.execute(
        """
        UPDATE insider_trades
        SET intimation_date = filed_at::date
        WHERE filed_at IS NOT NULL
          AND abs(intimation_date - filed_at::date) > 365
        """
    )

    # Relisting/stale-prev-close discontinuities must not become momentum or
    # breadth signals. The OHLC rows remain intact for historical inspection.
    op.execute(
        """
        UPDATE daily_prices
        SET change_pct = NULL
        WHERE abs(change_pct) > 100
        """
    )


def downgrade() -> None:
    op.drop_constraint("uq_daily_prices_date_symbol", "daily_prices", type_="primary")
    op.create_unique_constraint(
        "uq_daily_prices_date_symbol",
        "daily_prices",
        ["trading_date", "symbol_id"],
    )
    op.add_column(
        "daily_prices",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.execute("UPDATE daily_prices SET id = gen_random_uuid() WHERE id IS NULL")
    op.alter_column("daily_prices", "id", nullable=False)
    op.create_primary_key("daily_prices_pkey", "daily_prices", ["id"])
