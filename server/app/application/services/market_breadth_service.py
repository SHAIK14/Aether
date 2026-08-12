"""Market internals: A/D line, net bars, 52W highs/lows, MA% confirmation.

Not Pulse Hot %. Not a mystery score.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.ma_breadth_service import MaBreadthService, MaLine
from app.infrastructure.persistence.models import (
    DailyPriceModel,
    IndexMemberModel,
    IndexPriceModel,
)

UNIVERSES = {
    "nifty50": "NIFTY50",
    "nifty500": "NIFTY500",
    "niftybank": "NIFTYBANK",
    "all": None,
}
OVERLAY = {
    "nifty50": "NIFTY50",
    "nifty500": "NIFTY500",
    "niftybank": "NIFTYBANK",
    "all": "NIFTY50",
}


@dataclass(slots=True)
class BreadthDay:
    date: date
    adv: int
    dec: int
    unc: int
    net: int
    ad_line: int
    nh: int
    nl: int
    index_close: Decimal | None
    mcclellan: Decimal | None


@dataclass(slots=True)
class BreadthToday:
    adv: int
    dec: int
    unc: int
    net: int
    ratio: Decimal | None
    nh: int
    nl: int


@dataclass(slots=True)
class BreadthSnapshot:
    asof: date | None
    universe: str
    universe_n: int
    formula: str
    today: BreadthToday | None
    ma_read: str
    ma_lines: list[MaLine] = field(default_factory=list)
    series: list[BreadthDay] = field(default_factory=list)


_SNAP: dict[tuple[str, int, date | None], BreadthSnapshot] = {}


class MarketBreadthService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def snapshot(self, universe: str = "nifty500", *, sessions: int = 126) -> BreadthSnapshot:
        uni = universe if universe in UNIVERSES else "nifty500"
        sessions = max(21, min(sessions, 252))
        asof = (
            await self._session.execute(select(func.max(DailyPriceModel.trading_date)))
        ).scalar_one_or_none()
        hit = _SNAP.get((uni, sessions, asof))
        if hit is not None:
            return hit
        empty = BreadthSnapshot(
            asof=asof,
            universe=uni,
            universe_n=0,
            formula="A/D = change_pct ≷ 0 · line = Σ(A−D) · NH/NL = session high/low = 252-session extreme",
            today=None,
            ma_read="—",
        )
        if asof is None:
            return empty

        code = UNIVERSES[uni]
        lookback = asof - timedelta(days=420)
        ad_rows = await self._ad_by_day(lookback, asof, code)
        if not ad_rows:
            return empty
        hi_lo = await self._nh_nl_by_day(lookback, asof, code)
        idx = await self._index_closes(lookback, asof, OVERLAY[uni])

        # Keep last `sessions` for the chart; McClellan needs ~39 extra behind.
        dates = [d for d, *_ in ad_rows]
        cut = dates[-sessions] if len(dates) > sessions else dates[0]
        ad_line = 0
        nets: list[int] = []
        built: list[BreadthDay] = []
        for d, adv, dec, unc in ad_rows:
            net = adv - dec
            ad_line += net
            nets.append(net)
            nh, nl = hi_lo.get(d, (0, 0))
            built.append(
                BreadthDay(
                    date=d,
                    adv=adv,
                    dec=dec,
                    unc=unc,
                    net=net,
                    ad_line=ad_line,
                    nh=nh,
                    nl=nl,
                    index_close=idx.get(d),
                    mcclellan=None,
                )
            )
        mcc = _mcclellan([b.net for b in built])
        for b, m in zip(built, mcc, strict=True):
            b.mcclellan = m
        series = [b for b in built if b.date >= cut]
        rebase_ad_line(series)

        last = series[-1] if series else None
        today = None
        if last:
            ratio = (Decimal(last.adv) / Decimal(last.dec)).quantize(Decimal("0.01")) if last.dec else None
            today = BreadthToday(
                adv=last.adv,
                dec=last.dec,
                unc=last.unc,
                net=last.net,
                ratio=ratio,
                nh=last.nh,
                nl=last.nl,
            )

        ma = await MaBreadthService(self._session).snapshot("all" if uni == "all" else "nifty500")

        n = last.adv + last.dec + last.unc if last else 0
        snap = BreadthSnapshot(
            asof=asof,
            universe=uni,
            universe_n=n,
            formula="A/D = change_pct ≷ 0 · line = Σ(A−D) · NH/NL = session extreme = 252-session high/low",
            today=today,
            ma_read=ma.read,
            ma_lines=ma.lines,
            series=series,
        )
        if len(_SNAP) > 24:
            _SNAP.clear()
        _SNAP[(uni, sessions, asof)] = snap
        return snap

    async def _ad_by_day(self, start: date, asof: date, code: str | None) -> list[tuple[date, int, int, int]]:
        adv = func.sum(case((DailyPriceModel.change_pct > 0, 1), else_=0))
        dec = func.sum(case((DailyPriceModel.change_pct < 0, 1), else_=0))
        n = func.count()
        stmt = (
            select(DailyPriceModel.trading_date, adv, dec, n)
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= asof)
            .where(DailyPriceModel.change_pct.is_not(None))
        )
        if code:
            stmt = stmt.join(
                IndexMemberModel, IndexMemberModel.symbol_id == DailyPriceModel.symbol_id
            ).where(IndexMemberModel.code == code)
        stmt = stmt.group_by(DailyPriceModel.trading_date).order_by(DailyPriceModel.trading_date)
        rows = (await self._session.execute(stmt)).all()
        out: list[tuple[date, int, int, int]] = []
        for d, a, de, tot in rows:
            a_i, de_i, tot_i = int(a or 0), int(de or 0), int(tot or 0)
            out.append((d, a_i, de_i, max(0, tot_i - a_i - de_i)))
        return out

    async def _nh_nl_by_day(self, start: date, asof: date, code: str | None) -> dict[date, tuple[int, int]]:
        h52 = func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).over(
            partition_by=DailyPriceModel.symbol_id,
            order_by=DailyPriceModel.trading_date,
            rows=(-251, 0),
        )
        l52 = func.min(DailyPriceModel.low * DailyPriceModel.adj_factor).over(
            partition_by=DailyPriceModel.symbol_id,
            order_by=DailyPriceModel.trading_date,
            rows=(-251, 0),
        )
        inner = select(
            DailyPriceModel.trading_date.label("d"),
            (DailyPriceModel.high * DailyPriceModel.adj_factor).label("h"),
            (DailyPriceModel.low * DailyPriceModel.adj_factor).label("lo"),
            h52.label("h52"),
            l52.label("l52"),
        ).where(DailyPriceModel.trading_date >= start - timedelta(days=400))
        if code:
            inner = inner.join(
                IndexMemberModel, IndexMemberModel.symbol_id == DailyPriceModel.symbol_id
            ).where(IndexMemberModel.code == code)
        sub = inner.subquery()
        stmt = (
            select(
                sub.c.d,
                func.sum(case((sub.c.h >= sub.c.h52, 1), else_=0)),
                func.sum(case((sub.c.lo <= sub.c.l52, 1), else_=0)),
            )
            .where(sub.c.d >= start)
            .where(sub.c.d <= asof)
            .group_by(sub.c.d)
        )
        return {
            d: (int(nh or 0), int(nl or 0))
            for d, nh, nl in (await self._session.execute(stmt)).all()
        }

    async def _index_closes(self, start: date, asof: date, code: str) -> dict[date, Decimal]:
        rows = (
            await self._session.execute(
                select(IndexPriceModel.trading_date, IndexPriceModel.close)
                .where(IndexPriceModel.code == code)
                .where(IndexPriceModel.trading_date >= start)
                .where(IndexPriceModel.trading_date <= asof)
            )
        ).all()
        return {d: Decimal(str(c)) for d, c in rows}


def rebase_ad_line(series: list[BreadthDay]) -> None:
    """Visible window starts at 0: first bar's line equals that day's net."""
    if not series:
        return
    base = series[0].ad_line - series[0].net
    for b in series:
        b.ad_line -= base


def _mcclellan(nets: list[int]) -> list[Decimal | None]:
    """EMA19 − EMA39 of daily net advances. None until 39 observations."""
    if not nets:
        return []
    e19 = _ema(nets, 19)
    e39 = _ema(nets, 39)
    out: list[Decimal | None] = []
    for i, (a, b) in enumerate(zip(e19, e39, strict=True)):
        if i < 38:
            out.append(None)
        else:
            out.append((Decimal(str(a)) - Decimal(str(b))).quantize(Decimal("0.1")))
    return out


def _ema(vals: list[int], span: int) -> list[float]:
    k = 2 / (span + 1)
    out: list[float] = []
    e: float | None = None
    for v in vals:
        e = float(v) if e is None else e + k * (float(v) - e)
        out.append(e)
    return out
