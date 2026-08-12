"""sector_index_daily: add level (sector/industry/benchmark) to the PRIMARY KEY.

Real name collisions exist between NSE-sector and Screener-industry taxonomy
(e.g. "Construction", "Power" appear at both levels) -- name+date alone isn't
a safe key once industry-level rows are added.

Verified against the live DB before writing this: the only constraint on this
table is `uq_sector_index_sector_date`, and it is actually the PRIMARY KEY
(not a separate unique constraint mirroring it, despite the name) -- SQLAlchemy
used the explicit UniqueConstraint name for the PK since both were declared
over the same (sector, trading_date) columns.

Revision ID: 015
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "015"
down_revision: Union[str, None] = "014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BENCHMARK_CODES = ("NIFTY50", "NIFTY500", "NIFTYMIDCAP150", "NIFTYSMALLCAP250")


def upgrade() -> None:
    op.add_column(
        "sector_index_daily", sa.Column("level", sa.String(16), nullable=False, server_default="sector")
    )
    codes = "'" + "','".join(BENCHMARK_CODES) + "'"
    op.execute(f"UPDATE sector_index_daily SET level = 'benchmark' WHERE sector IN ({codes})")

    op.drop_constraint("uq_sector_index_sector_date", "sector_index_daily", type_="primary")
    op.create_primary_key(
        "uq_sector_index_level_sector_date", "sector_index_daily", ["level", "sector", "trading_date"]
    )

    op.drop_index("ix_sector_index_date", table_name="sector_index_daily")
    op.create_index("ix_sector_index_level_date", "sector_index_daily", ["level", "trading_date"])


def downgrade() -> None:
    op.drop_index("ix_sector_index_level_date", table_name="sector_index_daily")
    op.create_index("ix_sector_index_date", "sector_index_daily", ["trading_date"])

    op.drop_constraint("uq_sector_index_level_sector_date", "sector_index_daily", type_="primary")
    op.create_primary_key(
        "uq_sector_index_sector_date", "sector_index_daily", ["sector", "trading_date"]
    )

    op.drop_column("sector_index_daily", "level")
