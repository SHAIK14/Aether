"""Store plug: the engine's ne_ tables in Aether's Postgres (migration 036)."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from news_engine.model import Batch, Story

CHUNK = 1000


def _json(v: Any) -> str:
    return json.dumps(v, default=lambda o: o.isoformat() if isinstance(o, (date, datetime)) else str(o), ensure_ascii=False)


def symbol_id(entity: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(entity)
    except ValueError:
        return None


async def known(session: AsyncSession, ids: list[str], hashes: list[str]) -> set[str]:
    out: set[str] = set()
    for i in range(0, max(len(ids), len(hashes)), 5000):
        rows = (
            await session.execute(
                text("SELECT id, hash FROM ne_item WHERE id = ANY(:ids) OR hash = ANY(:h)"),
                {"ids": ids[i : i + 5000], "h": hashes[i : i + 5000]},
            )
        ).all()
        for r in rows:
            out.add(r.id)
            out.add(r.hash)
    return out


async def recent_stories(session: AsyncSession, since: datetime) -> list[Story]:
    rows = (
        await session.execute(
            text(
                "SELECT s.*, (SELECT array_agg(item_id) FROM ne_story_item i WHERE i.story_id = s.id) AS items "
                "FROM ne_story s WHERE s.last_seen >= :since"
            ),
            {"since": since},
        )
    ).mappings().all()
    return [
        Story(
            id=r["id"], entity=r["entity"], type=r["type"], first_seen=r["first_seen"], last_seen=r["last_seen"],
            first_source=r["first_source"], families=set(r["families"] or []), sources=set(r["sources"] or []),
            item_ids=list(r["items"] or []), confirmed=r["confirmed"],
            amount_cr=float(r["amount_cr"]) if r["amount_cr"] is not None else None,
            signature=tuple(r["signature"] or ()), title=r["title"], priority=r["priority"], direction=r["direction"],
            day=r["day"].isoformat(), changed="",
        )
        for r in rows
    ]


_ITEM = text(
    """
    INSERT INTO ne_item (id, source, family, trust, kind, published_at, seen_at, title, body, category, url, data, hash, entities, backfilled)
    VALUES (:id, :source, :family, :trust, :kind, :published_at, :seen_at, :title, :body, :category, :url,
            CAST(:data AS jsonb), :hash, CAST(:entities AS jsonb), :backfilled)
    ON CONFLICT (id) DO NOTHING
    """
)
_STORY = text(
    """
    INSERT INTO ne_story (id, entity, symbol_id, type, first_seen, last_seen, first_source, families, sources, n_items,
                          confirmed, amount_cr, signature, title, priority, direction, day)
    VALUES (:id, :entity, :symbol_id, :type, :first_seen, :last_seen, :first_source, CAST(:families AS jsonb),
            CAST(:sources AS jsonb), :n_items, :confirmed, :amount_cr, CAST(:signature AS jsonb), :title, :priority, :direction, :day)
    ON CONFLICT (id) DO UPDATE SET last_seen = EXCLUDED.last_seen, families = EXCLUDED.families, sources = EXCLUDED.sources,
        n_items = EXCLUDED.n_items, confirmed = EXCLUDED.confirmed, amount_cr = EXCLUDED.amount_cr, title = EXCLUDED.title,
        priority = EXCLUDED.priority, direction = EXCLUDED.direction
    """
)
_STORY_ITEM = text("INSERT INTO ne_story_item (story_id, item_id) VALUES (:story_id, :item_id) ON CONFLICT DO NOTHING")
_EVENT = text(
    """
    INSERT INTO ne_event (id, item_id, story_id, entity, symbol_id, type, grp, direction, facts, rule, published_at, seen_at,
                          trust, family, relevance, size_tier, size_pct, size_base, priority, score, novelty, confirmed, line, title, url, backfilled)
    VALUES (:id, :item_id, :story_id, :entity, :symbol_id, :type, :grp, :direction, CAST(:facts AS jsonb), :rule, :published_at, :seen_at,
            :trust, :family, :relevance, :size_tier, :size_pct, :size_base, :priority, CAST(:score AS jsonb), :novelty, :confirmed, :line, :title, :url, :backfilled)
    ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, grp = EXCLUDED.grp, direction = EXCLUDED.direction, facts = EXCLUDED.facts,
        rule = EXCLUDED.rule, size_tier = EXCLUDED.size_tier, size_pct = EXCLUDED.size_pct, size_base = EXCLUDED.size_base,
        priority = EXCLUDED.priority, score = EXCLUDED.score, confirmed = EXCLUDED.confirmed, line = EXCLUDED.line
    """
)
_LINK = text("INSERT INTO ne_link (src, dst, kind) VALUES (:src, :dst, :kind) ON CONFLICT DO NOTHING")


async def _many(session: AsyncSession, stmt, rows: list[dict]) -> None:
    for i in range(0, len(rows), CHUNK):
        await session.execute(stmt, rows[i : i + CHUNK])


async def save(session: AsyncSession, batch: Batch, *, commit: bool = True) -> None:
    await _many(session, _ITEM, [
        {
            "id": i.id, "source": i.source, "family": i.family[:8], "trust": i.trust, "kind": i.kind,
            "published_at": i.published_at, "seen_at": i.seen_at, "title": i.title, "body": i.body or None,
            "category": (i.category or "")[:200] or None, "url": i.url, "data": _json(i.data or {}), "hash": i.hash,
            "entities": _json(i.entities or [[f"sector:{s}", 60] for s in i.sectors]), "backfilled": i.backfilled,
        }
        for i in batch.items
    ])
    await _many(session, _STORY, [
        {
            "id": s.id, "entity": s.entity, "symbol_id": symbol_id(s.entity), "type": s.type, "first_seen": s.first_seen,
            "last_seen": s.last_seen, "first_source": s.first_source, "families": _json(sorted(s.families)),
            "sources": _json(sorted(s.sources)), "n_items": len(s.item_ids), "confirmed": s.confirmed, "amount_cr": s.amount_cr,
            "signature": _json(list(s.signature)), "title": s.title[:2000], "priority": s.priority, "direction": s.direction,
            "day": date.fromisoformat(s.day),
        }
        for s in batch.stories
    ])
    await _many(session, _STORY_ITEM, [{"story_id": e.story_id, "item_id": e.item_id} for e in batch.events])
    await _many(session, _EVENT, [
        {
            "id": e.id, "item_id": e.item_id, "story_id": e.story_id, "entity": e.entity, "symbol_id": symbol_id(e.entity),
            "type": e.type, "grp": e.group, "direction": e.direction, "facts": _json(e.facts), "rule": e.rule[:120],
            "published_at": e.published_at, "seen_at": e.seen_at, "trust": e.trust, "family": e.family[:8],
            "relevance": e.relevance, "size_tier": e.size_tier, "size_pct": e.size_pct, "size_base": e.size_base,
            "priority": e.priority, "score": _json(e.score), "novelty": e.novelty, "confirmed": e.confirmed,
            "line": e.line, "title": e.title, "url": e.url, "backfilled": e.backfilled,
        }
        for e in batch.events
    ])
    if batch.links:
        await _many(session, _LINK, [{"src": l.src, "dst": l.dst, "kind": l.kind} for l in batch.links])
    if commit:
        await session.commit()


async def save_health(session: AsyncSession, status: list[dict]) -> None:
    await _many(session, text(
        "INSERT INTO ne_source_health (name, data, updated_at) VALUES (:name, CAST(:data AS jsonb), now()) "
        "ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()"
    ), [{"name": s["name"], "data": _json(s)} for s in status])
    await session.commit()


async def update_event(session: AsyncSession, event_id: str, **fields: Any) -> None:
    sets, params = [], {"id": event_id}
    for k, v in fields.items():
        if k in ("facts", "score"):
            sets.append(f"{k} = CAST(:{k} AS jsonb)")
            params[k] = _json(v)
        else:
            sets.append(f"{k} = :{k}")
            params[k] = v
    await session.execute(text(f"UPDATE ne_event SET {', '.join(sets)} WHERE id = :id"), params)
