"""Concall transcripts read: highlights per document, order book, read status.

Revision ID: 033
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "033"
down_revision: Union[str, None] = "032"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ok = highlights stored; thin = cover letter or scanned image; fail = could not be fetched.
    op.add_column("corp_documents", sa.Column("text_status", sa.String(8), nullable=True))
    op.add_column("corp_documents", sa.Column("order_book_cr", sa.Numeric(14, 2), nullable=True))
    op.create_table(
        "doc_highlights",
        sa.Column(
            "doc_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("corp_documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("pos", sa.SmallInteger(), nullable=False),
        sa.Column("topic", sa.String(16), nullable=False),
        sa.Column("text", sa.String(400), nullable=False),
        sa.PrimaryKeyConstraint("doc_id", "pos", name="pk_doc_highlights"),
    )


def downgrade() -> None:
    op.drop_table("doc_highlights")
    op.drop_column("corp_documents", "order_book_cr")
    op.drop_column("corp_documents", "text_status")
