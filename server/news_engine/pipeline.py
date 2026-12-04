"""The pipeline (docs/NEWS_ENGINE.md §8): normalise → resolve entities → drop exact
repeats → classify → extract facts → size → merge into stories → score → write.

The Engine is pure: it takes raw items and a StoryIndex of recent stories and returns
a Batch. Saving, alerting and reactions are done by the host through the plugs.
"""

from __future__ import annotations

import hashlib
from bisect import insort
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime, timedelta

from news_engine import classify, dedup, extract, score, taxonomy
from news_engine.clock import ist
from news_engine.model import PRIMARY, Batch, Event, Item, Link, RawItem, Story
from news_engine.plugs import Classifier, EntityResolver, Writer
from news_engine.text import clean_text, strip_boilerplate
from news_engine.writer import TemplateWriter

NEAR_WINDOW_H = 72
CROSS_SOURCE_H = 36  # the same filing on NSE and BSE, or a headline about it
FOLLOW_UP_DAYS = 30  # same amount again: LoA, then the formal contract
NEWS_BEFORE_H = 24  # a headline may come up to a day before the filing ...
NEWS_AFTER_H = 72  # ... or up to three days after it
# Several items of these types on the same day are one story.
SAME_DAY = taxonomy.DAY_GROUPED | {
    "results", "results_date", "concall", "presentation", "analyst_meet", "rating_up", "rating_down", "rating_action",
    "dividend", "board_meeting", "spurt_clarification", "routine", "insolvency", "kmp_change", "director_change", "business_update",
}
UNCONFIRMED = " · unconfirmed, news only"
FOLLOW_UP_TYPES = {"order_win", "acquisition", "divestment", "fund_raise", "buyback", "capex", "penalty", "open_offer"}


def _story_id(event_id: str) -> str:
    return "s" + hashlib.blake2b(event_id.encode(), digest_size=10).hexdigest()


def _amount_close(a: float | None, b: float | None, tol: float = 0.02) -> bool:
    return a is not None and b is not None and abs(a - b) <= tol * max(abs(a), abs(b), 0.01)


class StoryIndex:
    """Recent stories per entity, newest last. Load the last week from the Store
    before a live run; a backfill builds it as it goes."""

    def __init__(self, stories: Iterable[Story] = ()) -> None:
        self._by: dict[str, list[Story]] = defaultdict(list)
        for s in stories:
            self.add(s)

    def add(self, s: Story) -> None:
        insort(self._by[s.entity], s, key=lambda x: x.first_seen)

    def for_entity(self, entity: str) -> list[Story]:
        return self._by.get(entity, [])

    def prune(self, before: datetime) -> None:
        for k in list(self._by):
            keep = [s for s in self._by[k] if s.last_seen >= before]
            if keep:
                self._by[k] = keep
            else:
                del self._by[k]

    def __len__(self) -> int:
        return sum(len(v) for v in self._by.values())


def match_story(index: StoryIndex, event: Event, item: Item, sig: tuple[int, ...]) -> Story | None:
    """The story this event belongs to, or None for a new story."""
    day = ist(event.published_at).date().isoformat()
    amount = event.facts.get("amount_cr")
    for s in reversed(index.for_entity(event.entity)):
        gap_h = (event.published_at - s.first_seen).total_seconds() / 3600
        if gap_h > FOLLOW_UP_DAYS * 24:
            break
        if abs(gap_h) <= NEAR_WINDOW_H and sig and dedup.similarity(sig, s.signature) >= dedup.NEAR:
            return s
        if s.type != event.type:
            continue
        if event.type in SAME_DAY and s.day == day and (event.type not in taxonomy.DAY_GROUPED or s.direction == event.direction):
            return s
        amounts_ok = amount is None or s.amount_cr is None or _amount_close(amount, s.amount_cr)
        new_family = item.family not in s.families
        if new_family and amounts_ok:
            if item.family == "news" or "news" in s.families and len(s.families) == 1:
                if -NEWS_BEFORE_H <= gap_h <= NEWS_AFTER_H:
                    return s
            elif abs(gap_h) <= CROSS_SOURCE_H:
                return s
        if event.type in FOLLOW_UP_TYPES and _amount_close(amount, s.amount_cr) and 0 <= gap_h <= FOLLOW_UP_DAYS * 24:
            return s
    return None


class Engine:
    def __init__(
        self,
        resolver: EntityResolver,
        *,
        classifier: Classifier | None = None,
        writer: Writer | None = None,
    ) -> None:
        self.resolver = resolver
        self.classifier = classifier or classify.RulesClassifier()
        self.writer = writer or TemplateWriter()

    # ---- steps -------------------------------------------------------------------

    def normalise(self, raw: RawItem) -> Item:
        body = clean_text(raw.body)
        title = clean_text(raw.title) or strip_boilerplate(body, raw.category or "Filing")
        if raw.family in ("nse", "bse") and body and (not raw.title or raw.title == body):
            title = strip_boilerplate(body, raw.category or title)
        return Item(
            id=raw.id,
            source=raw.source,
            family=raw.family or raw.source,
            trust=raw.trust,
            kind=raw.kind,
            published_at=raw.published_at,
            seen_at=raw.seen_at,
            title=title[:500],
            body=body[:6000] if raw.kind != "news" else "",
            category=raw.category or "",
            url=raw.url,
            data=dict(raw.data),
            hints=dict(raw.hints),
            hash=dedup.content_hash(title, body, raw.url),
            backfilled=raw.backfilled,
        )

    def resolve(self, item: Item) -> None:
        eid = self.resolver.by_hint(item.hints) if item.hints else None
        if eid:
            item.entities = [(eid, 100)]
            return
        if item.kind == "filing" and item.family in ("nse", "bse"):
            return  # a filing of a company we don't track
        item.entities = self.resolver.resolve(item.title)
        if not item.entities:
            item.sectors = self.resolver.sectors(item.title)

    def targets(self, item: Item, code: str) -> list[tuple[str, int]]:
        if item.entities:
            return item.entities
        if item.sectors:
            return [(f"sector:{s}", 60) for s in item.sectors[:3]]
        if item.family in ("gov", "sebi") or code in ("policy",):
            return [("market", 50)]
        return []

    # ---- run ---------------------------------------------------------------------

    def process(self, raws: Iterable[RawItem], index: StoryIndex, known: set[str] | None = None) -> Batch:
        """known: item ids and content hashes already stored (exact repeats are skipped)."""
        known = set(known or ())
        batch = Batch()
        changed: dict[str, Story] = {}
        for raw in sorted(raws, key=lambda r: r.published_at):
            item = self.normalise(raw)
            if item.id in known or item.hash in known:
                batch.skipped += 1
                continue
            known.add(item.id)
            known.add(item.hash)
            self.resolve(item)
            code, rule, dir_override = self.classifier.classify(item)
            batch.items.append(item)
            sig = dedup.signature(item.title)
            text = item.text
            for entity, relevance in self.targets(item, code):
                ev = self._event(item, entity, relevance, code, rule, dir_override, text)
                story = match_story(index, ev, item, sig)
                ent = self.resolver.get(entity) if not entity.startswith(("sector:", "market")) else None
                repeat = story is not None
                if story is None:
                    story = Story(
                        id=_story_id(ev.id),
                        entity=entity,
                        type=code,
                        first_seen=ev.published_at,
                        last_seen=ev.published_at,
                        first_source=item.source,
                        families={item.family},
                        sources={item.source},
                        item_ids=[item.id],
                        confirmed=item.trust == PRIMARY,
                        amount_cr=ev.facts.get("amount_cr"),
                        signature=sig,
                        title=item.title,
                        direction=ev.direction,
                        day=ist(ev.published_at).date().isoformat(),
                        changed="new",
                    )
                    index.add(story)
                else:
                    if story.id not in changed:
                        story.changed = ""  # "changed" describes this batch only
                    was_confirmed = story.confirmed
                    new_family = item.family not in story.families
                    story.families.add(item.family)
                    story.sources.add(item.source)
                    story.item_ids.append(item.id)
                    story.last_seen = max(story.last_seen, ev.published_at)
                    story.confirmed = was_confirmed or item.trust == PRIMARY
                    if code in taxonomy.DAY_GROUPED and ev.facts.get("amount_cr") is not None:
                        story.amount_cr = round((story.amount_cr or 0) + ev.facts["amount_cr"], 2)
                    elif story.amount_cr is None:
                        story.amount_cr = ev.facts.get("amount_cr")
                    if story.confirmed and not was_confirmed:
                        if story.changed != "new":
                            story.changed = "confirmed"
                        first = f"{story.item_ids[0]}|{entity}"
                        batch.links.append(Link(first, ev.id, "news_to_filing"))
                    elif new_family and story.changed != "new":
                        story.changed = "source"
                if repeat and ev.facts.get("amount_cr") is None and story.amount_cr is not None and code not in taxonomy.DAY_GROUPED:
                    ev.facts["amount_cr"] = story.amount_cr
                    ev.facts["amount_from"] = "story"  # stated by another source of the same story
                if story.confirmed and UNCONFIRMED in story.title:
                    story.title = story.title.replace(UNCONFIRMED, "")
                ev.story_id = story.id
                ev.novelty = not repeat
                ev.confirmed = story.confirmed
                if code in taxonomy.DAY_GROUPED and repeat:
                    ev.facts["count"] = len(story.item_ids)
                    if story.amount_cr is not None:
                        ev.facts["story_amount_cr"] = story.amount_cr
                score.size(ev, ent)
                score.priority(ev, repeat=repeat)
                ev.line = self.writer.line(ev, ent)
                full = ev.priority + (30 if repeat else 0)
                if full > story.priority:
                    story.priority = full
                    story.title = ev.line
                    story.direction = ev.direction
                if code in taxonomy.DAY_GROUPED and repeat and story.amount_cr is not None:
                    tmp = Event(**{**{k: getattr(ev, k) for k in ev.__slots__}, "facts": {**ev.facts, "amount_cr": story.amount_cr}})
                    score.size(tmp, ent)
                    story.title = self.writer.line(tmp, ent)
                batch.events.append(ev)
                changed[story.id] = story
        batch.stories = list(changed.values())
        return batch

    def _event(self, item: Item, entity: str, relevance: int, code: str, rule: str, dir_override: int | None, text: str) -> Event:
        t = taxonomy.get(code)
        facts = extract.facts_for(code, text, item.data)
        direction = dir_override if dir_override is not None else classify.direction_for(code, text, t.direction)
        return Event(
            id=f"{item.id}|{entity}",
            item_id=item.id,
            entity=entity,
            type=code,
            group=t.group,
            direction=direction,
            facts=facts,
            rule=rule,
            published_at=item.published_at,
            seen_at=item.seen_at,
            trust=item.trust,
            family=item.family,
            relevance=relevance,
            title=item.title,
            url=item.url,
            backfilled=item.backfilled,
        )

    def reclassify(self, item: Item, extra_text: str) -> tuple[str, str, dict, int]:
        """Run classification and extraction again with more text (e.g. the attached
        PDF of a rating or order filing). Returns (type, rule, facts, direction)."""
        full = Item(**{**{k: getattr(item, k) for k in item.__slots__}, "body": (item.body + " " + extra_text)[:20000]})
        code, rule, dir_override = self.classifier.classify(full)
        t = taxonomy.get(code)
        facts = extract.facts_for(code, full.text, full.data)
        direction = dir_override if dir_override is not None else classify.direction_for(code, full.text, t.direction)
        return code, rule + "+pdf", facts, direction


def window_start(now: datetime, days: int = 8) -> datetime:
    return now - timedelta(days=days)
