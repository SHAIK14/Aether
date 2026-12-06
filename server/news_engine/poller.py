"""Which sources are due, with a free backup when one fails.

Every source runs on its own interval (faster in market hours). When a source has
failed three times in a row, its backups switch to their fast interval until it
recovers: NSE down → BSE every ~25 s; publisher feeds down → Google News more often.
Both keep running when all is well; the story step merges what they both report."""

from __future__ import annotations

from datetime import datetime, timedelta

from news_engine.plugs import Source
from news_engine.sources.base import Health

FAIL_LIMIT = 3
BLOCKED_RETRY_S = 6 * 3600  # a source answering 401/403 is retried every 6 hours


class Poller:
    def __init__(self, sources: list[Source], backups: dict[str, list[str]] | None = None) -> None:
        self.sources = {s.name: s for s in sources}
        self.backups = backups or {}  # source name -> names of its backups
        self.health = {s.name: Health(s.name) for s in sources}
        self.cursor: dict[str, datetime | None] = {s.name: None for s in sources}

    def _backing_up(self, name: str) -> bool:
        return any(name in self.backups.get(p, []) and self.health[p].failures >= FAIL_LIMIT for p in self.backups if p in self.health)

    def interval(self, name: str, market_hours: bool) -> int:
        s = self.sources[name]
        if self._backing_up(name):
            return s.fast_interval_s
        base = s.fast_interval_s if market_hours else s.interval_s
        h = self.health[name]
        if h.failures and h.last_error and ("403" in h.last_error or "401" in h.last_error):
            return BLOCKED_RETRY_S  # the site is refusing us: ask rarely, don't hammer it
        if h.failures:
            base = min(base * (2 ** min(h.failures, 4)), 1800)  # back off while failing
        return base

    def due(self, now: datetime, market_hours: bool) -> list[Source]:
        out = []
        for name, s in self.sources.items():
            last = self.health[name].last_run
            if last is None or now - last >= timedelta(seconds=self.interval(name, market_hours)):
                out.append(s)
        return out

    def record_ok(self, name: str, now: datetime, items: list) -> None:
        self.health[name].ok(now, len(items))
        self.cursor[name] = now

    def record_new(self, items: list) -> None:
        """Latency of the items that were new to us (already-seen ones would inflate it)."""
        by: dict[str, list[float]] = {}
        for i in items:
            d = (i.seen_at - i.published_at).total_seconds()
            if i.kind != "data" and not i.backfilled and 0 <= d < 6 * 3600:
                by.setdefault(i.source, []).append(d)
        for name, ds in by.items():
            if name in self.health:
                self.health[name].add_delays(ds)

    def record_fail(self, name: str, now: datetime, err: str) -> None:
        self.health[name].fail(now, err)

    def status(self) -> list[dict]:
        out = []
        for name, h in self.health.items():
            d = h.as_dict()
            d["backup_active"] = self._backing_up(name)
            d["backups"] = self.backups.get(name, [])
            d["family"] = self.sources[name].family
            out.append(d)
        return out
