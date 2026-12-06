"""AetherScript interpreter over many stocks at once.

A port of client/chart-engine/script/run.ts. Every series is a 2-D array (stocks ×
sessions) on one shared date axis, so one pass of the script evaluates the whole
market. Missing values are NaN and never invented. Same rules as the chart:

- x[1] is the previous session; negative offsets are refused (no peeking ahead)
- security("W"/"M", expr) sees the last *finished* week or month
- buy()/sell() decide at a close and fill at the next session's open

Output functions the server uses (the chart ignores or draws them):
  scan(cond)            the scan condition (formula scanner)
  column(x, "Title")    a column in the scan / exploration table
  alert(cond, "text")   alert when cond is true on the latest bar
  rank(x)               order candidates in the portfolio backtest (higher first)
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

import numpy as np

from app.application.services.script.lang import Bin, Bool, Call, Id, Index, Num, ScriptError, Stmt, Str, Ternary, Unary, parse

PALETTE = ["#2962ff", "#f59e0b", "#ef4444", "#10b981", "#a855f7", "#0ea5e9", "#ec4899"]
HTF = {"W": "week", "1W": "week", "M": "month", "1M": "month"}
BUILTIN = ("open", "high", "low", "close", "volume")


@dataclass
class Frame:
    """Bars for many stocks on one date axis. Arrays are float64 (stocks × sessions)."""

    symbols: list[str]
    dates: list[date]
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray
    volume: np.ndarray

    # News engine events on this frame (optional): parallel arrays of row (stock),
    # col (reaction session), type, group, priority, direction. See event_series().
    events: dict | None = None

    @property
    def shape(self) -> tuple[int, int]:
        return self.close.shape

    def tail(self, sessions: int) -> Frame:
        if sessions >= len(self.dates):
            return self
        s = slice(-sessions, None)
        off = len(self.dates) - sessions
        ev = None
        if self.events is not None:
            keep = self.events["col"] >= off
            ev = {k: v[keep] for k, v in self.events.items()}
            ev["col"] = ev["col"] - off
        return Frame(self.symbols, self.dates[s], self.open[:, s], self.high[:, s], self.low[:, s], self.close[:, s], self.volume[:, s], ev)

    def pick(self, rows: list[int]) -> Frame:
        ev = None
        if self.events is not None:
            new_of = {old: new for new, old in enumerate(rows)}
            keep = np.array([r in new_of for r in self.events["row"]], dtype=bool)
            ev = {k: v[keep] for k, v in self.events.items()}
            ev["row"] = np.array([new_of[r] for r in ev["row"]], dtype=int)
        return Frame([self.symbols[i] for i in rows], self.dates, self.open[rows], self.high[rows], self.low[rows], self.close[rows], self.volume[rows], ev)


EVENT_STRONG = 50  # "good", "bad" and "any" count only stories of this priority or more


def event_series(frame: Frame, key: str) -> np.ndarray:
    """event("order_win") etc.: how many news-engine stories of that kind landed on each
    bar. key is an event type, a group, or good / bad / any (priority 50+)."""
    out = np.zeros(frame.shape)
    ev = frame.events
    if not ev or not len(ev["row"]):
        return out
    k = key.strip().lower()
    if k == "good":
        m = (ev["dir"] > 0) & (ev["pri"] >= EVENT_STRONG)
    elif k == "bad":
        m = (ev["dir"] < 0) & (ev["pri"] >= EVENT_STRONG)
    elif k == "any":
        m = ev["pri"] >= EVENT_STRONG
    else:
        m = (ev["type"] == k) | (ev["group"] == k)
    np.add.at(out, (ev["row"][m], ev["col"][m]), 1.0)
    return out


def story_priority_series(frame: Frame) -> np.ndarray:
    """story_priority(): the highest story priority on each bar (0 when none)."""
    out = np.zeros(frame.shape)
    ev = frame.events
    if ev and len(ev["row"]):
        np.maximum.at(out, (ev["row"], ev["col"]), ev["pri"].astype(float))
    return out


@dataclass
class Output:
    title: str = "Script"
    overlay: bool = True
    inputs: list[dict] = field(default_factory=list)
    plots: list[dict] = field(default_factory=list)
    scan: np.ndarray | None = None
    columns: list[tuple[str, np.ndarray]] = field(default_factory=list)
    alerts: list[tuple[str, np.ndarray]] = field(default_factory=list)
    rank: np.ndarray | None = None
    buy: np.ndarray | None = None
    sell: np.ndarray | None = None
    short: np.ndarray | None = None
    cover: np.ndarray | None = None
    stop_pct: float | None = None
    target_pct: float | None = None

    @property
    def has_strategy(self) -> bool:
        return any(x is not None for x in (self.buy, self.sell, self.short, self.cover))


# ---- series helpers (all along the last axis) -----------------------------------------


def _is_series(v) -> bool:
    return isinstance(v, np.ndarray)


def truthy(x: np.ndarray) -> np.ndarray:
    return ~np.isnan(x) & (x != 0)


def shift(x: np.ndarray, k: int) -> np.ndarray:
    out = np.full_like(x, np.nan)
    if k == 0:
        return x.copy()
    if k < x.shape[-1]:
        out[..., k:] = x[..., :-k]
    return out


def sma(x: np.ndarray, n: int) -> np.ndarray:
    valid = ~np.isnan(x)
    v = np.where(valid, x, 0.0)
    cs = np.cumsum(v, axis=-1)
    cc = np.cumsum(valid, axis=-1)
    s = cs.copy()
    c = cc.astype(float)
    s[..., n:] = cs[..., n:] - cs[..., :-n]
    c[..., n:] = cc[..., n:] - cc[..., :-n]
    out = np.where(c == n, s / n, np.nan)
    out[..., : n - 1] = np.nan
    return out


def ema(x: np.ndarray, n: int, alpha: float | None = None) -> np.ndarray:
    a = 2 / (n + 1) if alpha is None else alpha
    out = np.full_like(x, np.nan)
    rows = x.shape[:-1]
    prev = np.full(rows, np.nan)
    seed = np.zeros(rows)
    seen = np.zeros(rows)
    for t in range(x.shape[-1]):
        v = x[..., t]
        have = ~np.isnan(v)
        empty = np.isnan(prev)
        warm = have & empty
        run = have & ~empty
        seed = np.where(warm, seed + np.where(have, v, 0.0), seed)
        seen = np.where(warm, seen + 1, seen)
        prev = np.where(run, prev + a * (np.where(have, v, 0.0) - prev), prev)
        prev = np.where(warm & (seen == n), seed / n, prev)
        out[..., t] = prev
    return out


def rma(x: np.ndarray, n: int) -> np.ndarray:
    return ema(x, n, 1 / n)


def _windows(x: np.ndarray, n: int) -> np.ndarray:
    return np.lib.stride_tricks.sliding_window_view(x, n, axis=-1)


def _windowed(x: np.ndarray, n: int, f) -> np.ndarray:
    out = np.full_like(x, np.nan)
    if n <= x.shape[-1]:
        out[..., n - 1 :] = f(_windows(x, n))
    return out


def wma(x: np.ndarray, n: int) -> np.ndarray:
    w = np.arange(1, n + 1, dtype=float)
    return _windowed(x, n, lambda win: (win @ w) / (n * (n + 1) / 2))


def stdev(x: np.ndarray, n: int) -> np.ndarray:
    m = sma(x, n)

    def f(win):
        mm = m[..., n - 1 :][..., None]
        return np.sqrt(np.mean((win - mm) ** 2, axis=-1))

    return _windowed(x, n, f)


def rsi(x: np.ndarray, n: int) -> np.ndarray:
    prev = shift(x, 1)
    up = np.maximum(0.0, x - prev)
    dn = np.maximum(0.0, prev - x)
    g = rma(up[..., 1:], n)
    l = rma(dn[..., 1:], n)
    out = np.full_like(x, np.nan)
    with np.errstate(divide="ignore", invalid="ignore"):
        r = np.where(l == 0, 100.0, 100 - 100 / (1 + g / l))
    r = np.where(np.isnan(g) | np.isnan(l), np.nan, r)
    out[..., 1:] = r
    return out


def barssince(c: np.ndarray) -> np.ndarray:
    out = np.full_like(c, np.nan)
    last = np.full(c.shape[:-1], -1.0)
    hit = truthy(c)
    for t in range(c.shape[-1]):
        last = np.where(hit[..., t], t, last)
        out[..., t] = np.where(last < 0, np.nan, t - last)
    return out


def js_round(x, digits: float = 0):
    f = 10**digits
    return np.floor(np.asarray(x) * f + 0.5) / f


# ---- weekly / monthly ---------------------------------------------------------------


def _bucket_ids(dates: list[date], kind: str) -> np.ndarray:
    keys = [(d.toordinal() - d.weekday()) if kind == "week" else (d.year * 12 + d.month) for d in dates]
    ids = np.zeros(len(keys), dtype=int)
    for i in range(1, len(keys)):
        ids[i] = ids[i - 1] + (keys[i] != keys[i - 1])
    return ids


def _last_valid(block: np.ndarray) -> np.ndarray:
    ok = ~np.isnan(block)
    idx = block.shape[-1] - 1 - np.argmax(ok[..., ::-1], axis=-1)
    out = np.take_along_axis(block, idx[..., None], axis=-1)[..., 0]
    return np.where(ok.any(axis=-1), out, np.nan)


def _first_valid(block: np.ndarray) -> np.ndarray:
    ok = ~np.isnan(block)
    idx = np.argmax(ok, axis=-1)
    out = np.take_along_axis(block, idx[..., None], axis=-1)[..., 0]
    return np.where(ok.any(axis=-1), out, np.nan)


def resample(frame: Frame, kind: str) -> tuple[Frame, np.ndarray]:
    ids = _bucket_ids(frame.dates, kind)
    nb = int(ids[-1]) + 1 if len(ids) else 0
    S = frame.shape[0]
    o, h, l, c, v = (np.full((S, nb), np.nan) for _ in range(5))
    starts = np.searchsorted(ids, np.arange(nb), side="left")
    ends = np.searchsorted(ids, np.arange(nb), side="right")
    with np.errstate(all="ignore"):
        import warnings

        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            for b in range(nb):
                a, e = starts[b], ends[b]
                o[:, b] = _first_valid(frame.open[:, a:e])
                h[:, b] = np.nanmax(frame.high[:, a:e], axis=-1)
                l[:, b] = np.nanmin(frame.low[:, a:e], axis=-1)
                c[:, b] = _last_valid(frame.close[:, a:e])
                vol = frame.volume[:, a:e]
                v[:, b] = np.where(np.isnan(c[:, b]), np.nan, np.nansum(vol, axis=-1))
    dates = [frame.dates[s] for s in starts]
    return Frame(frame.symbols, dates, o, h, l, c, v), ids


# ---- interpreter --------------------------------------------------------------------


def run_script(src: str | list[Stmt], frame: Frame, overrides: dict | None = None) -> Output:
    prog = parse(src) if isinstance(src, str) else src
    return _Program(prog, frame, overrides or {}).run()[0]


class _Program:
    def __init__(self, prog: list[Stmt], frame: Frame, overrides: dict, seed: dict | None = None) -> None:
        self.prog = prog
        self.frame = frame
        self.overrides = overrides
        self.out = Output()
        self.assigning: str | None = None
        f = frame
        self.vars: dict[str, object] = {
            "open": f.open,
            "high": f.high,
            "low": f.low,
            "close": f.close,
            "volume": f.volume,
            "hl2": (f.high + f.low) / 2,
            "hlc3": (f.high + f.low + f.close) / 3,
            "ohlc4": (f.open + f.high + f.low + f.close) / 4,
            "bar_index": np.broadcast_to(np.arange(f.shape[1], dtype=float), f.shape).copy(),
            "na": float("nan"),
        }
        self.vars.update(seed or {})

    def run(self) -> tuple[Output, dict]:
        with np.errstate(all="ignore"):
            for st in self.prog:
                self.assigning = st.name if st.kind == "assign" else None
                v = self.ev(st.expr)
                if st.kind == "assign":
                    if st.name in BUILTIN:
                        raise ScriptError(f'"{st.name}" is built in and can\'t be reassigned', st.pos)
                    self.vars[st.name] = v
        return self.out, self.vars

    # -- helpers --
    def S(self, v, pos: int) -> np.ndarray:
        if _is_series(v):
            return v
        if isinstance(v, str):
            raise ScriptError("Expected a number or series, got text", pos)
        return np.full(self.frame.shape, float(v))

    @staticmethod
    def num(v, pos: int, what: str = "number") -> float:
        if isinstance(v, bool):
            return 1.0 if v else 0.0
        if isinstance(v, (int, float)):
            return float(v)
        raise ScriptError(f"Expected a constant {what}", pos)

    def length(self, v, pos: int) -> int:
        n = int(js_round(self.num(v, pos, "length")))
        if n < 1 or n > 5000:
            raise ScriptError("Length must be between 1 and 5000", pos)
        return n

    def security(self, node: Call):
        if len(node.args) < 2:
            raise ScriptError('security() needs a timeframe and an expression: security("W", sma(close, 10))', node.pos)
        tf = str(self.ev(node.args[0]))
        kind = HTF.get(tf)
        if not kind:
            raise ScriptError('security() supports "W" (weekly) and "M" (monthly) on daily charts', node.pos)
        htf, ids = resample(self.frame, kind)
        scalars = {k: v for k, v in self.vars.items() if not _is_series(v)}
        sub = _Program([Stmt("assign", node.args[1], node.pos, "__htf")], htf, self.overrides, scalars)
        hv = sub.S(sub.run()[1].get("__htf", float("nan")), node.pos)
        out = np.full(self.frame.shape, np.nan)
        prev = ids - 1
        ok = prev >= 0
        out[:, ok] = hv[:, prev[ok]]
        return out

    def call(self, node: Call):
        if node.name == "security":
            return self.security(node)
        a = [self.ev(x) for x in node.args]
        named = {k: self.ev(v) for k, v in node.named.items()}
        p = node.pos
        o = self.out

        def arg(i: int, name: str | None = None):
            if name and name in named:
                return named[name]
            return a[i] if i < len(a) else None

        def text(i: int, name: str, fallback: str) -> str:
            v = arg(i, name)
            return fallback if v is None else str(v)

        n = node.name
        if n in ("study", "indicator", "strategy"):
            o.title = text(0, "title", o.title)
            if "overlay" in named:
                o.overlay = bool(named["overlay"])
            return 0.0
        if n == "input":
            key = self.assigning or f"input{len(o.inputs) + 1}"
            d = arg(0, "defval")
            if d is None or _is_series(d):
                raise ScriptError("input() needs a constant default", p)
            o.inputs.append({"key": key, "title": text(1, "title", key), "default": d})
            ov = self.overrides.get(key)
            numeric = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)  # noqa: E731
            if ov is None:
                return d
            if numeric(d) and numeric(ov):
                return float(ov)
            return ov if type(ov) is type(d) else d
        if n == "plot":
            o.plots.append({"title": text(1, "title", f"Plot {len(o.plots) + 1}"), "values": self.S(a[0] if a else float("nan"), p)})
            return 0.0
        if n in ("hline", "plotshape"):
            return 0.0
        if n in ("buy", "sell", "short", "cover"):
            setattr(o, n, self.S(a[0] if a else False, p))
            return 0.0
        if n == "stop":
            o.stop_pct = self.num(a[0] if a else None, p)
            return 0.0
        if n == "target":
            o.target_pct = self.num(a[0] if a else None, p)
            return 0.0
        if n == "scan":
            o.scan = self.S(a[0] if a else False, p)
            return 0.0
        if n == "column":
            o.columns.append((text(1, "title", f"Column {len(o.columns) + 1}"), self.S(a[0] if a else float("nan"), p)))
            return 0.0
        if n == "alert":
            o.alerts.append((text(1, "message", "Alert"), self.S(a[0] if a else False, p)))
            return 0.0
        if n == "rank":
            o.rank = self.S(a[0] if a else float("nan"), p)
            return 0.0

        def L(i: int) -> int:
            return self.length(a[i] if i < len(a) else None, p)

        def X(i: int) -> np.ndarray:
            return self.S(a[i] if i < len(a) else None, p)

        if n == "sma":
            return sma(X(0), L(1))
        if n == "ema":
            return ema(X(0), L(1))
        if n == "rma":
            return rma(X(0), L(1))
        if n == "wma":
            return wma(X(0), L(1))
        if n == "stdev":
            return stdev(X(0), L(1))
        if n == "highest":
            return _windowed(X(0), L(1), lambda w: np.max(w, axis=-1))
        if n == "lowest":
            return _windowed(X(0), L(1), lambda w: np.min(w, axis=-1))
        if n == "sum":
            return _windowed(X(0), L(1), lambda w: np.sum(w, axis=-1))
        if n == "rsi":
            return rsi(X(0), L(1))
        if n == "tr":
            return self._tr()
        if n == "atr":
            return rma(self._tr(), L(0))
        if n in ("change", "mom"):
            x = X(0)
            k = 1 if len(a) < 2 or a[1] is None else L(1)
            return x - shift(x, k)
        if n == "roc":
            x = X(0)
            prev = shift(x, L(1))
            return np.where((prev != 0) & ~np.isnan(prev), (x - prev) / prev * 100, np.nan)
        if n in ("crossover", "crossunder", "cross"):
            x, y = X(0), X(1)
            x1, y1 = shift(x, 1), shift(y, 1)
            up = (x1 <= y1) & (x > y)
            dn = (x1 >= y1) & (x < y)
            r = up if n == "crossover" else dn if n == "crossunder" else up | dn
            r = r.astype(float)
            r[..., 0] = 0
            return r
        if n == "within":
            # within(cond, n): cond was true on any of the last n bars (this one included)
            c = truthy(X(0)).astype(float)
            k = L(1)
            cs = np.cumsum(c, axis=-1)
            past = shift(cs, k)
            return ((cs - np.nan_to_num(past, nan=0.0)) > 0).astype(float)
        if n == "barssince":
            return barssince(X(0))
        if n == "event":
            if not a or not isinstance(a[0], str):
                raise ScriptError('event() needs a kind in quotes, e.g. event("order_win")', p)
            return event_series(self.frame, a[0])
        if n == "story_priority":
            return story_priority_series(self.frame)
        if n == "nz":
            fill = 0.0 if len(a) < 2 or a[1] is None else self.num(a[1], p)
            v = a[0]
            if _is_series(v):
                return np.where(np.isnan(v), fill, v)
            return fill if isinstance(v, float) and np.isnan(v) else v
        if n in ("max", "min", "pow"):
            f = {"max": np.maximum, "min": np.minimum, "pow": np.power}[n]
            if not any(_is_series(v) for v in a):
                r = f(self.num(a[0], p), self.num(a[1], p))
                return float(r)
            return f(X(0), X(1))
        if n in ("abs", "sqrt", "log", "exp", "round"):
            digits = self.num(a[1], p) if n == "round" and len(a) > 1 and a[1] is not None else 0
            fn = {"abs": np.abs, "sqrt": np.sqrt, "log": np.log, "exp": np.exp, "round": lambda v: js_round(v, digits)}[n]
            v = a[0] if a else None
            if _is_series(v):
                return fn(v)
            return float(fn(self.num(v, p)))
        raise ScriptError(f'Unknown function "{n}"', p)

    def _tr(self) -> np.ndarray:
        h, l, c = self.vars["high"], self.vars["low"], self.vars["close"]
        c1 = shift(c, 1)
        r = np.maximum(np.maximum(h - l, np.abs(h - c1)), np.abs(l - c1))
        r[..., 0] = (h - l)[..., 0]
        return r

    @staticmethod
    def arith(op: str, x, y):
        if op == "+":
            return x + y
        if op == "-":
            return x - y
        if op == "*":
            return x * y
        if op == "/":
            return np.where(y == 0, np.nan, x / np.where(y == 0, 1, y))
        if op == "%":
            return np.fmod(x, y)
        if op == ">":
            return (x > y) * 1.0
        if op == "<":
            return (x < y) * 1.0
        if op == ">=":
            return (x >= y) * 1.0
        if op == "<=":
            return (x <= y) * 1.0
        if op == "==":
            return (x == y) * 1.0
        if op == "!=":
            return (x != y) * 1.0
        tx = ~np.isnan(x) & (x != 0)
        ty = ~np.isnan(y) & (y != 0)
        if op == "and":
            return (tx & ty) * 1.0
        if op == "or":
            return (tx | ty) * 1.0
        return np.nan

    def ev(self, node):
        if isinstance(node, (Num, Str, Bool)):
            return node.v
        if isinstance(node, Id):
            if node.name not in self.vars:
                raise ScriptError(f'Unknown name "{node.name}"', node.pos)
            return self.vars[node.name]
        if isinstance(node, Call):
            return self.call(node)
        if isinstance(node, Index):
            k = int(js_round(self.num(self.ev(node.offset), node.pos, "offset")))
            if k < 0:
                raise ScriptError("History offset can't be negative (no peeking ahead)", node.pos)
            return shift(self.S(self.ev(node.target), node.pos), k)
        if isinstance(node, Unary):
            v = self.ev(node.arg)
            if node.op == "-":
                return -v if _is_series(v) else -self.num(v, node.pos)
            if _is_series(v):
                return (~truthy(v)) * 1.0
            x = self.num(v, node.pos)
            return 0.0 if (x == x and x != 0) else 1.0
        if isinstance(node, Bin):
            l, r = self.ev(node.left), self.ev(node.right)
            if isinstance(l, str) or isinstance(r, str):
                raise ScriptError("Text can't be used in arithmetic", node.pos)
            if not _is_series(l) and not _is_series(r):
                return float(self.arith(node.op, np.float64(self.num(l, node.pos)), np.float64(self.num(r, node.pos))))
            return self.arith(node.op, self.S(l, node.pos), self.S(r, node.pos))
        if isinstance(node, Ternary):
            c = self.ev(node.cond)
            a = self.ev(node.a)
            b = self.ev(node.b)
            if not _is_series(c):
                x = self.num(c, node.pos)
                return a if (x == x and x != 0) else b
            return np.where(truthy(c), self.S(a, node.pos), self.S(b, node.pos))
        raise ScriptError("Unknown syntax", 0)
