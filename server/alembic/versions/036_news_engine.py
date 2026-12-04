"""News engine tables (prefix ne_), see docs/NEWS_ENGINE.md §15.

ne_item      every item as it arrived (append-only): filing, headline or data row
ne_story     one real-world happening; ne_story_item links all its items
ne_event     the classified, scored event per story and company
ne_link      event → event (news → filing, pledge → release, order → concall ...)
ne_reaction  returns after each event, raw and against market and sector
ne_base_rate what each kind of event has done before, recomputed nightly
ne_calendar  what is coming (results dates, ex-dates, expiries ...)
ne_promise   management guidance and whether it was kept
ne_source_health, ne_alert  source status; alerts sent (one per user per story)

Revision ID: 036
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision: str = "036"
down_revision: Union[str, None] = "035"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "ne_item",
        sa.Column("id", sa.String(200), primary_key=True),
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("family", sa.String(8), nullable=False),
        sa.Column("trust", sa.String(10), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("published_at", TZ, nullable=False),
        sa.Column("seen_at", TZ, nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("body", sa.Text()),
        sa.Column("category", sa.String(200)),
        sa.Column("url", sa.Text()),
        sa.Column("data", JSONB()),
        sa.Column("hash", sa.String(32), nullable=False),
        sa.Column("entities", JSONB()),
        sa.Column("backfilled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_ne_item_hash", "ne_item", ["hash"])
    op.create_index("ix_ne_item_published", "ne_item", ["published_at"])
    op.create_index("ix_ne_item_source_seen", "ne_item", ["source", "seen_at"])

    op.create_table(
        "ne_story",
        sa.Column("id", sa.String(24), primary_key=True),
        sa.Column("entity", sa.String(80), nullable=False),
        sa.Column("symbol_id", UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE")),
        sa.Column("type", sa.String(24), nullable=False),
        sa.Column("first_seen", TZ, nullable=False),
        sa.Column("last_seen", TZ, nullable=False),
        sa.Column("first_source", sa.String(24), nullable=False),
        sa.Column("families", JSONB(), nullable=False),
        sa.Column("sources", JSONB(), nullable=False),
        sa.Column("n_items", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("confirmed", sa.Boolean(), nullable=False),
        sa.Column("amount_cr", sa.Numeric(16, 2)),
        sa.Column("signature", JSONB()),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("priority", sa.SmallInteger(), nullable=False),
        sa.Column("direction", sa.SmallInteger(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
    )
    op.create_index("ix_ne_story_entity_seen", "ne_story", ["entity", "first_seen"])
    op.create_index("ix_ne_story_seen", "ne_story", ["first_seen"])
    op.create_table(
        "ne_story_item",
        sa.Column("story_id", sa.String(24), nullable=False),
        sa.Column("item_id", sa.String(200), nullable=False),
        sa.PrimaryKeyConstraint("story_id", "item_id", name="pk_ne_story_item"),
    )

    op.create_table(
        "ne_event",
        sa.Column("id", sa.String(290), primary_key=True),
        sa.Column("item_id", sa.String(200), nullable=False),
        sa.Column("story_id", sa.String(24), nullable=False),
        sa.Column("entity", sa.String(80), nullable=False),
        sa.Column("symbol_id", UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE")),
        sa.Column("type", sa.String(24), nullable=False),
        sa.Column("grp", sa.String(12), nullable=False),
        sa.Column("direction", sa.SmallInteger(), nullable=False),
        sa.Column("facts", JSONB()),
        sa.Column("rule", sa.String(120), nullable=False),
        sa.Column("published_at", TZ, nullable=False),
        sa.Column("seen_at", TZ, nullable=False),
        sa.Column("trust", sa.String(10), nullable=False),
        sa.Column("family", sa.String(8), nullable=False),
        sa.Column("relevance", sa.SmallInteger(), nullable=False),
        sa.Column("size_tier", sa.String(8)),
        sa.Column("size_pct", sa.Numeric(12, 2)),
        sa.Column("size_base", sa.String(5)),
        sa.Column("priority", sa.SmallInteger(), nullable=False),
        sa.Column("score", JSONB()),
        sa.Column("novelty", sa.Boolean(), nullable=False),
        sa.Column("confirmed", sa.Boolean(), nullable=False),
        sa.Column("line", sa.Text(), nullable=False),
        sa.Column("title", sa.Text()),
        sa.Column("url", sa.Text()),
        sa.Column("backfilled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("enriched", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_ne_event_symbol_pub", "ne_event", ["symbol_id", "published_at"])
    op.create_index("ix_ne_event_type_pub", "ne_event", ["type", "published_at"])
    op.create_index("ix_ne_event_pub", "ne_event", ["published_at"])
    op.create_index("ix_ne_event_story", "ne_event", ["story_id"])
    op.create_index("ix_ne_event_entity", "ne_event", ["entity", "published_at"])

    op.create_table(
        "ne_link",
        sa.Column("src", sa.String(290), nullable=False),
        sa.Column("dst", sa.String(290), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.PrimaryKeyConstraint("src", "dst", "kind", name="pk_ne_link"),
    )
    op.create_index("ix_ne_link_dst", "ne_link", ["dst"])

    cols = [sa.Column(f"{p}{h}", sa.Float()) for p in ("r", "ar", "as") for h in (0, 1, 5, 20, 60)]
    op.create_table(
        "ne_reaction",
        sa.Column("event_id", sa.String(290), primary_key=True),
        sa.Column("reaction_date", sa.Date(), nullable=False),
        sa.Column("base_date", sa.Date(), nullable=False),
        *cols,
        sa.Column("vol_ratio", sa.Float()),
        sa.Column("complete", sa.Boolean(), nullable=False),
        sa.Column("computed_at", TZ, server_default=sa.func.now()),
    )
    op.create_table(
        "ne_base_rate",
        sa.Column("type", sa.String(24), nullable=False),
        sa.Column("dir", sa.String(1), nullable=False),
        sa.Column("size", sa.String(8), nullable=False),
        sa.Column("cap", sa.String(8), nullable=False),
        sa.Column("window", sa.String(14), nullable=False),
        sa.Column("n", sa.Integer(), nullable=False),
        sa.Column("thin", sa.Boolean(), nullable=False),
        sa.Column("stats", JSONB(), nullable=False),
        sa.Column("computed_at", TZ, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("type", "dir", "size", "cap", "window", name="pk_ne_base_rate"),
    )
    op.create_table(
        "ne_calendar",
        sa.Column("id", sa.String(160), primary_key=True),
        sa.Column("symbol_id", UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE")),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("meta", JSONB()),
        sa.Column("updated_at", TZ, server_default=sa.func.now()),
    )
    op.create_index("ix_ne_calendar_day", "ne_calendar", ["day"])
    op.create_index("ix_ne_calendar_symbol", "ne_calendar", ["symbol_id", "day"])
    op.create_table(
        "ne_promise",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("symbol_id", UUID(as_uuid=True), sa.ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False),
        sa.Column("metric", sa.String(20), nullable=False),
        sa.Column("unit", sa.String(3), nullable=False),
        sa.Column("low", sa.Float(), nullable=False),
        sa.Column("high", sa.Float(), nullable=False),
        sa.Column("period", sa.String(8), nullable=False),
        sa.Column("said_on", sa.Date(), nullable=False),
        sa.Column("sentence", sa.Text(), nullable=False),
        sa.Column("source", sa.Text()),
        sa.Column("status", sa.String(14), nullable=False),
        sa.Column("actual", sa.Float()),
        sa.Column("note", sa.Text()),
        sa.Column("checked_at", TZ, server_default=sa.func.now()),
    )
    op.create_index("ix_ne_promise_symbol", "ne_promise", ["symbol_id", "said_on"])
    op.create_table(
        "ne_source_health",
        sa.Column("name", sa.String(24), primary_key=True),
        sa.Column("data", JSONB(), nullable=False),
        sa.Column("updated_at", TZ, server_default=sa.func.now()),
    )
    op.create_table(
        "ne_alert",
        sa.Column("user_id", sa.String(64), nullable=False),
        sa.Column("story_id", sa.String(24), nullable=False),
        sa.Column("event_id", sa.String(290), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("priority", sa.SmallInteger(), nullable=False),
        sa.Column("published_at", TZ, nullable=False),
        sa.Column("seen_at", TZ, nullable=False),
        sa.Column("alerted_at", TZ, nullable=False),
        sa.Column("pushed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.PrimaryKeyConstraint("user_id", "story_id", "kind", name="pk_ne_alert"),
    )
    op.create_index("ix_ne_alert_time", "ne_alert", ["alerted_at"])


def downgrade() -> None:
    for t in ("ne_alert", "ne_source_health", "ne_promise", "ne_calendar", "ne_base_rate", "ne_reaction", "ne_link", "ne_event", "ne_story_item", "ne_story", "ne_item"):
        op.drop_table(t)
