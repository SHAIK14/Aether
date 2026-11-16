"""Today's shortlist: the tested "leader near its high" setup, ranked and split
by how far each stock has already gone. Pure functions; shortlist_service.py
does the reading.

Only signals that held in both halves of the combination study add points:
  hot group (30%+ of the industry burst in 10 sessions)  +2   (+3.3 at 60 sessions)
  RS 90 or higher                                         +1
  ADR 4% or higher                                        +1
Everything else on a row (catalyst, results date, order book) is context for
the reader, not part of the rank.

Buckets come from the fuel read (fuel.py):
  ready   coiled / resting / base   has not gone yet
  moving  fresh / running           already under way
  late    extended                  far above its 50-day average
This sorts by state. It does not predict which day a stock moves; the study
found no timing signal (tightness, volume dry-up) that added anything.
"""

from __future__ import annotations

HOT_GROUP_PCT = 30.0
BUCKET_OF = {
    "coiled": "ready", "resting": "ready", "base": "ready",
    "fresh": "moving", "running": "moving",
    "extended": "late",
}
BUCKET_LIMIT = {"ready": 12, "moving": 12, "late": 6}
PER_INDUSTRY = 3  # one hot group must not fill the whole list


def _f(v) -> float | None:
    return float(v) if v is not None else None


def score(hit: dict) -> tuple[int, list[str]]:
    points, why = 0, []
    hot = _f(hit.get("group_hot_pct"))
    if hot is not None and hot >= HOT_GROUP_PCT:
        points += 2
        why.append(f"Hot group ({hot:.0f}% of it moved)")
    rs = hit.get("rs_rating")
    if rs is not None and rs >= 90:
        points += 1
        why.append(f"RS {rs}")
    adr = _f(hit.get("adr"))
    if adr is not None and adr >= 4:
        points += 1
        why.append(f"Moves {adr:.1f}% a day")
    return points, why


def rank(hits: list[dict]) -> dict[str, list[dict]]:
    """hits -> {'ready': [...], 'moving': [...], 'late': [...]}, best first."""
    out: dict[str, list[dict]] = {"ready": [], "moving": [], "late": []}
    scored = []
    for h in hits:
        bucket = BUCKET_OF.get(h.get("fuel_state") or "")
        if bucket is None:
            continue
        points, why = score(h)
        scored.append((bucket, points, _f(h.get("group_hot_pct")) or 0.0, h.get("rs_rating") or 0, h, why))
    scored.sort(key=lambda x: (-x[1], -x[2], -x[3], x[4]["symbol"]))
    seen: dict[tuple[str, str], int] = {}
    for bucket, points, _, _, h, why in scored:
        if len(out[bucket]) >= BUCKET_LIMIT[bucket]:
            continue
        key = (bucket, h.get("industry") or "")
        if seen.get(key, 0) >= PER_INDUSTRY:
            continue
        seen[key] = seen.get(key, 0) + 1
        out[bucket].append({**h, "score": points, "why": why})
    return out
