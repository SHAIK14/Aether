"""Links between events of one company (docs/NEWS_ENGINE.md §8 step 8), and sector
clusters across companies. Pure functions over simple dicts:
    {id, entity, type, at (datetime), rule, facts}
"""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

# (from type, to type, max days, link kind, extra check on the later event)
RULES: tuple[tuple[str, str, int, str], ...] = (
    ("pledge_create", "pledge_release", 365, "pledge_release"),
    ("fund_raise", "fund_raise", 180, "raise_allot"),
    ("order_win", "concall", 120, "order_to_concall"),
    ("results_date", "results", 60, "date_to_result"),
    ("open_offer", "open_offer", 180, "offer_follow_up"),
    ("merger", "merger", 540, "scheme_progress"),
)
CLUSTER_DAYS = 5
CLUSTER_MIN = 3
CLUSTER_TYPES = {"order_win", "approval", "rating_up", "rating_down", "capacity", "fda_observation", "penalty", "promoter_buy", "promoter_sell", "results", "guidance", "disruption"}


def link_events(events: list[dict[str, Any]]) -> list[tuple[str, str, str]]:
    """(from id, to id, kind) for each rule, each earlier event linked to the next
    matching one at most."""
    by_entity: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for e in events:
        by_entity[e["entity"]].append(e)
    out: list[tuple[str, str, str]] = []
    for evs in by_entity.values():
        evs.sort(key=lambda e: e["at"])
        for a_type, b_type, days, kind in RULES:
            for i, a in enumerate(evs):
                if a["type"] != a_type:
                    continue
                if kind == "raise_allot" and "allotment" in (a.get("rule") or ""):
                    continue  # an allotment is the end, not the start
                for b in evs[i + 1 :]:
                    if b["at"] - a["at"] > timedelta(days=days):
                        break
                    if b["type"] != b_type:
                        continue
                    if kind == "raise_allot" and "allotment" not in (b.get("rule") or ""):
                        continue
                    out.append((a["id"], b["id"], kind))
                    break
    return out


def sector_clusters(events: list[dict[str, Any]], sector_of: dict[str, str | None]) -> list[dict[str, Any]]:
    """Several companies in one sector with the same event type within a few days,
    e.g. defence orders. Events: novel stories only."""
    groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for e in events:
        sec = sector_of.get(e["entity"])
        if sec and e["type"] in CLUSTER_TYPES:
            groups[(sec, e["type"])].append(e)
    out = []
    for (sec, typ), evs in groups.items():
        evs.sort(key=lambda e: e["at"])
        i = 0
        while i < len(evs):
            j = i
            while j + 1 < len(evs) and evs[j + 1]["at"] - evs[i]["at"] <= timedelta(days=CLUSTER_DAYS):
                j += 1
            members = evs[i : j + 1]
            ents = {e["entity"] for e in members}
            if len(ents) >= CLUSTER_MIN:
                out.append({"sector": sec, "type": typ, "from": members[0]["at"], "to": members[-1]["at"], "entities": sorted(ents), "event_ids": [e["id"] for e in members]})
                i = j + 1
            else:
                i += 1
    return out
