"""news + news_symbols: publisher RSS headlines matched to stocks.

Revision ID: 030
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "030"
down_revision: Union[str, None] = "029"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "news",
        sa.Column("id", sa.String(32), primary_key=True),  # md5 of the link
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("title", sa.String(400), nullable=False),
        sa.Column("link", sa.Text(), nullable=False),
    )
    op.create_index("ix_news_published", "news", ["published_at"])
    op.create_table(
        "news_symbols",
        sa.Column("news_id", sa.String(32), sa.ForeignKey("news.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "symbol_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("symbols.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("news_id", "symbol_id", name="pk_news_symbols"),
    )
    op.create_index("ix_news_symbols_symbol", "news_symbols", ["symbol_id"])


def downgrade() -> None:
    op.drop_table("news_symbols")
    op.drop_index("ix_news_published", table_name="news")
    op.drop_table("news")
