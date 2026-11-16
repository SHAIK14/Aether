"""news_sectors: sectors a headline is about, for headlines naming no company.

Revision ID: 032
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "032"
down_revision: Union[str, None] = "031"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "news_sectors",
        sa.Column("news_id", sa.String(32), sa.ForeignKey("news.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sector", sa.String(64), nullable=False),
        sa.PrimaryKeyConstraint("news_id", "sector", name="pk_news_sectors"),
    )
    op.create_index("ix_news_sectors_sector", "news_sectors", ["sector"])


def downgrade() -> None:
    op.drop_table("news_sectors")
