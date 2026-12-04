from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import case, delete, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.entities import (
    IndustryDayRow,
    IndustryGroup,
    IndustryPulseResult,
    IndustryStock,
    IndustrySummary,
    MarketBreadth,
    MoverRow,
    Near52wStockRow,
    ScreenerRow,
    SectorRow,
    SectorSummary,
    StockRow,
    SyncJobStatus,
    SyncRun,
    Symbol,
    SymbolMeta,
)
from app.infrastructure.persistence.models import (
    DailyMetricsModel,
    DailyPriceModel,
    FundamentalsPeriodModel,
    NseFilingModel,
    SymbolMetaModel,
    SymbolModel,
    SyncRunModel,
)

# NSE equity often hits ±20% bands; flag near-band prints as likely circuit (heuristic).
CIRCUIT_PCT_ABS = Decimal("19.5")


def _is_likely_circuit(change_pct: Decimal) -> bool:
    return abs(change_pct) >= CIRCUIT_PCT_ABS


def _to_symbol(row: SymbolModel) -> Symbol:
    return Symbol(
        id=row.id,
        symbol=row.symbol,
        name=row.name,
        isin=row.isin,
        series=row.series,
        kite_instrument_token=row.kite_instrument_token,
        is_active=row.is_active,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class SqlAlchemySymbolRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_symbol(self, ticker: str) -> Symbol | None:
        result = await self._session.execute(
            select(SymbolModel).where(SymbolModel.symbol == ticker.upper())
        )
        row = result.scalar_one_or_none()
        return _to_symbol(row) if row else None

    async def search(self, q: str, limit: int = 12) -> list[Symbol]:
        needle = q.strip()
        if not needle:
            return []
        up = needle.upper()
        stmt = (
            select(SymbolModel)
            .where(SymbolModel.is_active.is_(True))
            .where(
                (SymbolModel.symbol.startswith(up)) | (SymbolModel.name.ilike(f"%{needle}%"))
            )
            # Exact ticker, then tickers starting with the text (shortest first), then names.
            .order_by(
                case(
                    (SymbolModel.symbol == up, 0),
                    (SymbolModel.symbol.startswith(up), 1),
                    (SymbolModel.name.ilike(f"{needle}%"), 2),
                    else_=3,
                ),
                func.length(SymbolModel.symbol),
                SymbolModel.symbol,
            )
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_to_symbol(r) for r in result.scalars().all()]

    async def list_active(self, limit: int | None = None) -> list[Symbol]:
        stmt = select(SymbolModel).where(SymbolModel.is_active.is_(True)).order_by(SymbolModel.symbol)
        if limit:
            stmt = stmt.limit(limit)
        result = await self._session.execute(stmt)
        return [_to_symbol(r) for r in result.scalars().all()]

    async def get_active_symbol_id_map(self) -> dict[str, UUID]:
        result = await self._session.execute(
            select(SymbolModel.symbol, SymbolModel.id).where(SymbolModel.is_active.is_(True))
        )
        return {row.symbol: row.id for row in result.all()}

    async def list_active_with_tokens(self, limit: int | None = None) -> list[Symbol]:
        stmt = (
            select(SymbolModel)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolModel.kite_instrument_token.is_not(None))
            .order_by(SymbolModel.symbol)
        )
        if limit:
            stmt = stmt.limit(limit)
        result = await self._session.execute(stmt)
        return [_to_symbol(r) for r in result.scalars().all()]

    async def apply_kite_tokens(self, token_map: dict[str, int]) -> int:
        if not token_map:
            return 0
        result = await self._session.execute(
            select(SymbolModel).where(SymbolModel.is_active.is_(True))
        )
        updated = 0
        for row in result.scalars().all():
            token = token_map.get(row.symbol)
            if token is None:
                continue
            if row.kite_instrument_token != token:
                row.kite_instrument_token = token
                updated += 1
        await self._session.flush()
        return updated

    async def upsert_batch(self, symbols: list[dict]) -> int:
        if not symbols:
            return 0
        stmt = insert(SymbolModel).values(symbols)
        stmt = stmt.on_conflict_do_update(
            index_elements=[SymbolModel.symbol],
            set_={
                "name": stmt.excluded.name,
                "isin": stmt.excluded.isin,
                "series": stmt.excluded.series,
                "kite_instrument_token": stmt.excluded.kite_instrument_token,
                "is_active": stmt.excluded.is_active,
                "updated_at": func.now(),
            },
        )
        await self._session.execute(stmt)
        return len(symbols)


class SqlAlchemySymbolMetaRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_symbol_id(self, symbol_id: UUID) -> SymbolMeta | None:
        result = await self._session.execute(
            select(SymbolMetaModel).where(SymbolMetaModel.symbol_id == symbol_id)
        )
        row = result.scalar_one_or_none()
        if not row:
            return None
        return SymbolMeta(
            symbol_id=row.symbol_id,
            sector=row.sector,
            industry=row.industry,
            source=row.source,
            updated_at=row.updated_at,
        )

    async def upsert_batch(self, rows: list[dict]) -> int:
        if not rows:
            return 0
        stmt = insert(SymbolMetaModel).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=[SymbolMetaModel.symbol_id],
            set_={
                "sector": stmt.excluded.sector,
                "industry": stmt.excluded.industry,
                "source": stmt.excluded.source,
                "updated_at": func.now(),
            },
        )
        await self._session.execute(stmt)
        return len(rows)

    async def upsert_fundamentals_batch(self, rows: list[dict]) -> int:
        """Upsert Yahoo/fundamentals fields; never overwrite Screener sector/industry."""
        if not rows:
            return 0
        stmt = insert(SymbolMetaModel).values(rows)
        stmt = stmt.on_conflict_do_update(
            index_elements=[SymbolMetaModel.symbol_id],
            set_={
                "market_cap_cr": stmt.excluded.market_cap_cr,
                "shares_outstanding": stmt.excluded.shares_outstanding,
                "float_shares": stmt.excluded.float_shares,
                "enterprise_value_cr": stmt.excluded.enterprise_value_cr,
                "trailing_pe": stmt.excluded.trailing_pe,
                "forward_pe": stmt.excluded.forward_pe,
                "price_to_book": stmt.excluded.price_to_book,
                "dividend_yield": stmt.excluded.dividend_yield,
                "beta": stmt.excluded.beta,
                "yahoo_sector": stmt.excluded.yahoo_sector,
                "yahoo_industry": stmt.excluded.yahoo_industry,
                "fundamentals_source": stmt.excluded.fundamentals_source,
                "fundamentals_asof": stmt.excluded.fundamentals_asof,
                "held_insiders_pct": stmt.excluded.held_insiders_pct,
                "held_institutions_pct": stmt.excluded.held_institutions_pct,
                "updated_at": func.now(),
            },
        )
        await self._session.execute(stmt)
        return len(rows)

    async def delete_by_source(self, source: str) -> int:
        result = await self._session.execute(
            delete(SymbolMetaModel).where(SymbolMetaModel.source == source)
        )
        return result.rowcount or 0

    async def list_sector_summaries(self) -> list[SectorSummary]:
        """Universe sectors from Screener map — no price join."""
        stmt = (
            select(
                SymbolMetaModel.sector,
                func.count().label("total"),
                func.count(func.distinct(SymbolMetaModel.industry)).label("industry_count"),
            )
            .join(SymbolModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.is_not(None))
            .group_by(SymbolMetaModel.sector)
            .order_by(func.count().desc(), SymbolMetaModel.sector)
        )
        result = await self._session.execute(stmt)
        return [
            SectorSummary(
                sector=row.sector,
                avg_change_pct=Decimal("0"),
                advancers=0,
                decliners=0,
                total=int(row.total or 0),
                industry_count=int(row.industry_count or 0),
            )
            for row in result.all()
        ]

    async def list_industries_in_sector(self, sector: str) -> list[IndustrySummary]:
        return await self.list_industries_in_sectors([sector])

    async def list_industries_in_sectors(self, sectors: list[str]) -> list[IndustrySummary]:
        if not sectors:
            return []
        stmt = (
            select(
                SymbolMetaModel.industry,
                SymbolMetaModel.sector,
                func.count().label("stock_count"),
            )
            .join(SymbolModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.in_(sectors))
            .where(SymbolMetaModel.industry.is_not(None))
            .group_by(SymbolMetaModel.industry, SymbolMetaModel.sector)
            .order_by(func.count().desc(), SymbolMetaModel.industry)
        )
        result = await self._session.execute(stmt)
        return [
            IndustrySummary(
                industry=row.industry,
                sector=row.sector,
                avg_change_pct=Decimal("0"),
                stock_count=int(row.stock_count or 0),
                advancers=0,
                decliners=0,
            )
            for row in result.all()
        ]

    async def list_stocks_in_industry(self, sector: str, industry: str) -> list[StockRow]:
        return await self.list_stocks_in_industry_across_sectors(industry, [sector])

    async def list_stocks_in_industry_across_sectors(
        self, industry: str, sectors: list[str]
    ) -> list[StockRow]:
        if not sectors:
            return []
        stmt = (
            select(SymbolModel.symbol, SymbolModel.name)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.in_(sectors))
            .where(SymbolMetaModel.industry == industry)
            .order_by(SymbolModel.symbol)
        )
        result = await self._session.execute(stmt)
        return [
            StockRow(
                symbol=row.symbol,
                name=row.name,
                change_pct=None,
                close=None,
                volume=None,
            )
            for row in result.all()
        ]

    async def list_all_industries(self) -> list[IndustrySummary]:
        stmt = (
            select(
                SymbolMetaModel.industry,
                SymbolMetaModel.sector,
                func.count().label("stock_count"),
            )
            .join(SymbolModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.industry.is_not(None))
            .where(SymbolMetaModel.sector.is_not(None))
            .group_by(SymbolMetaModel.industry, SymbolMetaModel.sector)
            .order_by(SymbolMetaModel.sector, func.count().desc())
        )
        result = await self._session.execute(stmt)
        return [
            IndustrySummary(
                industry=row.industry,
                sector=row.sector,
                avg_change_pct=Decimal("0"),
                stock_count=int(row.stock_count or 0),
                advancers=0,
                decliners=0,
            )
            for row in result.all()
        ]


class SqlAlchemyDailyPriceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_latest_trading_date(self) -> date | None:
        result = await self._session.execute(select(func.max(DailyPriceModel.trading_date)))
        return result.scalar_one_or_none()

    async def get_movers(
        self,
        trading_date: date,
        *,
        gainers: bool,
        limit: int,
        min_volume: int = 0,
    ) -> list[MoverRow]:
        order = DailyPriceModel.change_pct.desc() if gainers else DailyPriceModel.change_pct.asc()
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                DailyPriceModel.change_pct,
                DailyPriceModel.volume,
                DailyPriceModel.close,
                DailyPriceModel.delivery_pct,
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(DailyPriceModel.change_pct.is_not(None))
            .where(SymbolModel.is_active.is_(True))
        )
        if min_volume > 0:
            stmt = stmt.where(DailyPriceModel.volume >= min_volume)
        stmt = stmt.order_by(order).limit(limit)
        result = await self._session.execute(stmt)
        movers: list[MoverRow] = []
        for i, row in enumerate(result.all(), start=1):
            pct = Decimal(str(row.change_pct))
            movers.append(
                MoverRow(
                    rank=i,
                    symbol=row.symbol,
                    name=row.name,
                    sector=row.sector,
                    industry=row.industry,
                    change_pct=pct,
                    volume=int(row.volume),
                    close=Decimal(str(row.close)),
                    circuit=_is_likely_circuit(pct),
                    delivery_pct=Decimal(str(row.delivery_pct)) if row.delivery_pct is not None else None,
                )
            )
        return movers

    async def get_industry_day_rankings(
        self,
        trading_date: date,
        *,
        lookback_sessions: int = 1,
        min_pct: float = 0.0,
        rank_by: str = "hot",
        min_stocks: int = 3,
        limit: int = 40,
        top_per_industry: int = 5,
        min_volume: int = 0,
        min_traded_value_cr: float = 0.0,
        min_market_cap_cr: float = 0.0,
        overall_limit: int = 25,
    ) -> IndustryPulseResult:
        """Industry pulse with median or hot-breadth ranking.

        hot = % of members with return >= min_pct (ChartsMaze-style cluster view)
        median = median return of all members (broad industry health)
        min_stocks = min qualifiers when rank_by=hot (else min total members)
        min_market_cap_cr = Yahoo/Screener mcap filter (₹ Cr); null mcap excluded when > 0
        min_traded_value_cr = session traded value (close*volume/1e7) liquidity proxy
        """
        if lookback_sessions < 1:
            raise ValueError("lookback_sessions must be >= 1")
        mode = (rank_by or "hot").lower().strip()
        if mode not in {"hot", "median"}:
            raise ValueError("rank_by must be 'hot' or 'median'")

        empty = IndustryPulseResult(
            asof=trading_date,
            lookback_sessions=lookback_sessions,
            industries=tuple(),
            overall_gainers=tuple(),
            overall_losers=tuple(),
        )

        dates_stmt = (
            select(DailyPriceModel.trading_date)
            .where(DailyPriceModel.trading_date <= trading_date)
            .distinct()
            .order_by(DailyPriceModel.trading_date.desc())
            .limit(lookback_sessions + 1)
        )
        date_rows = (await self._session.execute(dates_stmt)).scalars().all()
        if len(date_rows) < lookback_sessions + 1:
            return empty
        asof = date_rows[0]
        base = date_rows[lookback_sessions]

        asof_stmt = (
            select(
                DailyPriceModel.symbol_id,
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.industry,
                SymbolMetaModel.sector,
                SymbolMetaModel.market_cap_cr,
                DailyPriceModel.close,
                DailyPriceModel.adj_factor,
                DailyPriceModel.volume,
                DailyPriceModel.change_pct,
                DailyMetricsModel.rs_rating,
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .outerjoin(
                DailyMetricsModel,
                (DailyMetricsModel.symbol_id == SymbolModel.id)
                & (DailyMetricsModel.asof_date == asof),
            )
            .where(DailyPriceModel.trading_date == asof)
            .where(SymbolMetaModel.industry.is_not(None))
            .where(SymbolModel.is_active.is_(True))
        )
        if min_volume > 0:
            asof_stmt = asof_stmt.where(DailyPriceModel.volume >= min_volume)
        asof_rows = (await self._session.execute(asof_stmt)).all()
        if not asof_rows:
            return empty

        min_tv = float(min_traded_value_cr)
        min_mcap = float(min_market_cap_cr)
        members: list[dict] = []
        if lookback_sessions == 1:
            for r in asof_rows:
                if r.change_pct is None:
                    continue
                close = float(r.close)
                vol = int(r.volume)
                tv_cr = close * vol / 1e7
                if min_tv > 0 and tv_cr < min_tv:
                    continue
                mcap = float(r.market_cap_cr) if r.market_cap_cr is not None else None
                if min_mcap > 0 and (mcap is None or mcap < min_mcap):
                    continue
                members.append(
                    {
                        "symbol": r.symbol,
                        "name": r.name,
                        "industry": r.industry,
                        "sector": r.sector,
                        "close": r.close,
                        "volume": vol,
                        "ret": float(r.change_pct),
                        "tv_cr": tv_cr,
                        "mcap_cr": mcap,
                        "rs_rating": r.rs_rating,
                    }
                )
        else:
            # Multi-session returns use split/bonus-adjusted closes (adj_factor).
            base_stmt = select(
                DailyPriceModel.symbol_id,
                (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close"),
            ).where(DailyPriceModel.trading_date == base)
            base_map = {
                row.symbol_id: row.close
                for row in (await self._session.execute(base_stmt)).all()
            }
            for r in asof_rows:
                base_close = base_map.get(r.symbol_id)
                if base_close is None or Decimal(str(base_close)) == 0:
                    continue
                close_raw = float(r.close)
                close_adj = close_raw * float(getattr(r, "adj_factor", 1) or 1)
                vol = int(r.volume)
                tv_cr = close_raw * vol / 1e7
                if min_tv > 0 and tv_cr < min_tv:
                    continue
                mcap = float(r.market_cap_cr) if r.market_cap_cr is not None else None
                if min_mcap > 0 and (mcap is None or mcap < min_mcap):
                    continue
                ret = (close_adj / float(base_close) - 1.0) * 100.0
                members.append(
                    {
                        "symbol": r.symbol,
                        "name": r.name,
                        "industry": r.industry,
                        "sector": r.sector,
                        "close": r.close,
                        "volume": vol,
                        "ret": ret,
                        "tv_cr": tv_cr,
                        "mcap_cr": mcap,
                        "rs_rating": r.rs_rating,
                    }
                )

        def _stock(m: dict) -> IndustryStock:
            pct = Decimal(str(round(m["ret"], 4)))
            return IndustryStock(
                symbol=m["symbol"],
                name=m["name"],
                change_pct=pct,
                volume=m["volume"],
                close=Decimal(str(m["close"])),
                circuit=lookback_sessions == 1 and _is_likely_circuit(pct),
                rs_rating=m.get("rs_rating"),
            )

        thr = float(min_pct)
        buckets: dict[str, list] = {}
        sector_votes: dict[str, dict[str, int]] = {}
        for m in members:
            buckets.setdefault(m["industry"], []).append(m)
            if m["sector"]:
                sector_votes.setdefault(m["industry"], {})
                sector_votes[m["industry"]][m["sector"]] = (
                    sector_votes[m["industry"]].get(m["sector"], 0) + 1
                )

        scored: list[IndustryDayRow] = []
        for industry, rows in buckets.items():
            pcts = sorted(m["ret"] for m in rows)
            mid = len(pcts) // 2
            median = pcts[mid] if len(pcts) % 2 else (pcts[mid - 1] + pcts[mid]) / 2
            avg = sum(pcts) / len(pcts)
            adv = sum(1 for p in pcts if p > 0)
            dec = sum(1 for p in pcts if p < 0)

            quals = [m for m in rows if m["ret"] >= thr] if thr > 0 else list(rows)
            losers_q = [m for m in rows if m["ret"] <= -thr] if thr > 0 else list(rows)
            quals.sort(key=lambda m: m["ret"], reverse=True)
            losers_q.sort(key=lambda m: m["ret"])
            hot_count = len(quals)
            hot_pct = (hot_count / len(rows) * 100.0) if rows else 0.0
            max_ret = max((m["ret"] for m in quals), default=0.0)

            if mode == "hot":
                if hot_count < min_stocks:
                    continue
            elif len(rows) < min_stocks:
                continue

            sector = None
            votes = sector_votes.get(industry) or {}
            if votes:
                sector = max(votes.items(), key=lambda kv: kv[1])[0]

            scored.append(
                IndustryDayRow(
                    rank=0,
                    industry=industry,
                    sector=sector,
                    median_change_pct=Decimal(str(round(median, 4))),
                    avg_change_pct=Decimal(str(round(avg, 4))),
                    hot_pct=Decimal(str(round(hot_pct, 4))),
                    hot_count=hot_count,
                    advancers=adv,
                    decliners=dec,
                    stock_count=len(rows),
                    max_return_pct=Decimal(str(round(max_ret, 4))),
                    top_gainers=tuple(_stock(m) for m in quals[:top_per_industry]),
                    top_losers=tuple(_stock(m) for m in losers_q[:top_per_industry]),
                    qualifiers=tuple(_stock(m) for m in quals[:40]),
                )
            )

        if mode == "hot":
            scored.sort(
                key=lambda g: (float(g.hot_pct), float(g.max_return_pct), float(g.median_change_pct)),
                reverse=True,
            )
        else:
            scored.sort(key=lambda g: float(g.median_change_pct), reverse=True)

        out: list[IndustryDayRow] = []
        for i, row in enumerate(scored[:limit], start=1):
            out.append(
                IndustryDayRow(
                    rank=i,
                    industry=row.industry,
                    sector=row.sector,
                    median_change_pct=row.median_change_pct,
                    avg_change_pct=row.avg_change_pct,
                    hot_pct=row.hot_pct,
                    hot_count=row.hot_count,
                    advancers=row.advancers,
                    decliners=row.decliners,
                    stock_count=row.stock_count,
                    max_return_pct=row.max_return_pct,
                    top_gainers=row.top_gainers,
                    top_losers=row.top_losers,
                    qualifiers=row.qualifiers,
                )
            )

        overall_g = sorted(members, key=lambda m: m["ret"], reverse=True)
        overall_l = sorted(members, key=lambda m: m["ret"])
        if thr > 0:
            overall_g = [m for m in overall_g if m["ret"] >= thr]
            overall_l = [m for m in overall_l if m["ret"] <= -thr]

        return IndustryPulseResult(
            asof=asof,
            lookback_sessions=lookback_sessions,
            industries=tuple(out),
            overall_gainers=tuple(_stock(m) for m in overall_g[:overall_limit]),
            overall_losers=tuple(_stock(m) for m in overall_l[:overall_limit]),
        )

    async def get_market_breadth(self, trading_date: date) -> MarketBreadth:
        stmt = select(
            func.count().filter(DailyPriceModel.change_pct > 0).label("advancers"),
            func.count().filter(DailyPriceModel.change_pct < 0).label("decliners"),
            func.count().filter(DailyPriceModel.change_pct == 0).label("unchanged"),
            func.avg(DailyPriceModel.change_pct).label("avg_change"),
        ).where(DailyPriceModel.trading_date == trading_date)
        result = await self._session.execute(stmt)
        row = result.one()
        avg = row.avg_change or 0
        return MarketBreadth(
            advancers=int(row.advancers or 0),
            decliners=int(row.decliners or 0),
            unchanged=int(row.unchanged or 0),
            avg_change_pct=Decimal(str(round(float(avg), 4))),
        )

    async def get_industry_groups(
        self, trading_date: date, threshold: float, min_stocks: int
    ) -> list[IndustryGroup]:
        stmt = (
            select(
                SymbolMetaModel.industry,
                SymbolModel.symbol,
                SymbolModel.name,
                DailyPriceModel.change_pct,
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.industry.is_not(None))
            .where(func.abs(DailyPriceModel.change_pct) >= threshold)
            .order_by(SymbolMetaModel.industry, DailyPriceModel.change_pct.desc())
        )
        result = await self._session.execute(stmt)
        groups: dict[str, list[IndustryStock]] = {}
        for row in result.all():
            groups.setdefault(row.industry, []).append(
                IndustryStock(
                    symbol=row.symbol,
                    name=row.name,
                    change_pct=Decimal(str(row.change_pct)),
                )
            )

        industry_groups: list[IndustryGroup] = []
        for industry, stocks in groups.items():
            if len(stocks) < min_stocks:
                continue
            avg = sum(float(s.change_pct) for s in stocks) / len(stocks)
            industry_groups.append(
                IndustryGroup(
                    industry=industry,
                    avg_change_pct=Decimal(str(round(avg, 4))),
                    stock_count=len(stocks),
                    stocks=tuple(stocks),
                )
            )
        industry_groups.sort(key=lambda g: float(g.avg_change_pct), reverse=True)
        return industry_groups

    async def get_sector_rows(self, trading_date: date) -> list[SectorRow]:
        sector_stmt = (
            select(
                SymbolMetaModel.sector,
                func.avg(DailyPriceModel.change_pct).label("avg_chg"),
                func.count().filter(DailyPriceModel.change_pct > 0).label("advancers"),
                func.count().filter(DailyPriceModel.change_pct < 0).label("decliners"),
                func.count().label("total"),
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.sector.is_not(None))
            .group_by(SymbolMetaModel.sector)
            .order_by(func.avg(DailyPriceModel.change_pct).desc())
        )
        result = await self._session.execute(sector_stmt)
        sectors: list[SectorRow] = []

        for row in result.all():
            top_stmt = (
                select(SymbolModel.symbol, SymbolModel.name, DailyPriceModel.change_pct)
                .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
                .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
                .where(DailyPriceModel.trading_date == trading_date)
                .where(SymbolMetaModel.sector == row.sector)
                .order_by(DailyPriceModel.change_pct.desc())
                .limit(5)
            )
            top_result = await self._session.execute(top_stmt)
            top_stocks = tuple(
                IndustryStock(
                    symbol=r.symbol,
                    name=r.name,
                    change_pct=Decimal(str(r.change_pct)),
                )
                for r in top_result.all()
            )
            sectors.append(
                SectorRow(
                    sector=row.sector,
                    avg_change_pct=Decimal(str(round(float(row.avg_chg or 0), 4))),
                    advancers=int(row.advancers or 0),
                    decliners=int(row.decliners or 0),
                    total=int(row.total or 0),
                    top_stocks=top_stocks,
                )
            )
        return sectors

    async def get_available_dates(self, limit: int = 30) -> list[date]:
        stmt = (
            select(DailyPriceModel.trading_date)
            .distinct()
            .order_by(DailyPriceModel.trading_date.desc())
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_sector_summaries(self, trading_date: date) -> list[SectorSummary]:
        stmt = (
            select(
                SymbolMetaModel.sector,
                func.avg(DailyPriceModel.change_pct).label("avg_chg"),
                func.count().filter(DailyPriceModel.change_pct > 0).label("advancers"),
                func.count().filter(DailyPriceModel.change_pct < 0).label("decliners"),
                func.count().label("total"),
                func.count(func.distinct(SymbolMetaModel.industry)).label("industry_count"),
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.sector.is_not(None))
            .group_by(SymbolMetaModel.sector)
            .order_by(func.avg(DailyPriceModel.change_pct).desc())
        )
        result = await self._session.execute(stmt)
        return [
            SectorSummary(
                sector=row.sector,
                avg_change_pct=Decimal(str(round(float(row.avg_chg or 0), 4))),
                advancers=int(row.advancers or 0),
                decliners=int(row.decliners or 0),
                total=int(row.total or 0),
                industry_count=int(row.industry_count or 0),
            )
            for row in result.all()
        ]

    async def get_industries_in_sector(self, trading_date: date, sector: str) -> list[IndustrySummary]:
        stmt = (
            select(
                SymbolMetaModel.industry,
                SymbolMetaModel.sector,
                func.avg(DailyPriceModel.change_pct).label("avg_chg"),
                func.count().label("stock_count"),
                func.count().filter(DailyPriceModel.change_pct > 0).label("advancers"),
                func.count().filter(DailyPriceModel.change_pct < 0).label("decliners"),
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.sector == sector)
            .where(SymbolMetaModel.industry.is_not(None))
            .group_by(SymbolMetaModel.industry, SymbolMetaModel.sector)
            .order_by(func.avg(DailyPriceModel.change_pct).desc())
        )
        result = await self._session.execute(stmt)
        return [
            IndustrySummary(
                industry=row.industry,
                sector=row.sector,
                avg_change_pct=Decimal(str(round(float(row.avg_chg or 0), 4))),
                stock_count=int(row.stock_count or 0),
                advancers=int(row.advancers or 0),
                decliners=int(row.decliners or 0),
            )
            for row in result.all()
        ]

    async def get_stocks_in_industry(
        self, trading_date: date, sector: str, industry: str
    ) -> list[StockRow]:
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                DailyPriceModel.change_pct,
                DailyPriceModel.close,
                DailyPriceModel.volume,
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.sector == sector)
            .where(SymbolMetaModel.industry == industry)
            .order_by(DailyPriceModel.change_pct.desc())
        )
        result = await self._session.execute(stmt)
        return [
            StockRow(
                symbol=row.symbol,
                name=row.name,
                change_pct=Decimal(str(row.change_pct)),
                close=Decimal(str(row.close)),
                volume=int(row.volume),
            )
            for row in result.all()
        ]

    async def get_all_industries(self, trading_date: date) -> list[IndustrySummary]:
        stmt = (
            select(
                SymbolMetaModel.industry,
                SymbolMetaModel.sector,
                func.avg(DailyPriceModel.change_pct).label("avg_chg"),
                func.count().label("stock_count"),
                func.count().filter(DailyPriceModel.change_pct > 0).label("advancers"),
                func.count().filter(DailyPriceModel.change_pct < 0).label("decliners"),
            )
            .join(SymbolModel, DailyPriceModel.symbol_id == SymbolModel.id)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyPriceModel.trading_date == trading_date)
            .where(SymbolMetaModel.industry.is_not(None))
            .where(SymbolMetaModel.sector.is_not(None))
            .group_by(SymbolMetaModel.industry, SymbolMetaModel.sector)
            .order_by(SymbolMetaModel.sector, func.avg(DailyPriceModel.change_pct).desc())
        )
        result = await self._session.execute(stmt)
        return [
            IndustrySummary(
                industry=row.industry,
                sector=row.sector,
                avg_change_pct=Decimal(str(round(float(row.avg_chg or 0), 4))),
                stock_count=int(row.stock_count or 0),
                advancers=int(row.advancers or 0),
                decliners=int(row.decliners or 0),
            )
            for row in result.all()
        ]

    async def list_stocks_with_prices(
        self,
        industry: str,
        sectors: list[str],
        trading_date: date,
        *,
        lookback_days: int = 365,
    ) -> list[StockRow]:
        if not sectors:
            return []
        start = trading_date - timedelta(days=lookback_days)
        high_sq = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).label("high_52w"),
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= trading_date)
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                DailyPriceModel.change_pct,
                (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close"),
                DailyPriceModel.volume,
                high_sq.c.high_52w,
            )
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .outerjoin(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == SymbolModel.id)
                & (DailyPriceModel.trading_date == trading_date),
            )
            .outerjoin(high_sq, high_sq.c.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.in_(sectors))
            .where(SymbolMetaModel.industry == industry)
            .order_by(DailyPriceModel.change_pct.desc().nullslast(), SymbolModel.symbol)
        )
        result = await self._session.execute(stmt)
        rows: list[StockRow] = []
        for row in result.all():
            pct_52 = None
            if row.close is not None and row.high_52w is not None and Decimal(str(row.high_52w)) != 0:
                pct_52 = (
                    (Decimal(str(row.close)) / Decimal(str(row.high_52w)) - Decimal(1)) * Decimal(100)
                ).quantize(Decimal("0.0001"))
            rows.append(
                StockRow(
                    symbol=row.symbol,
                    name=row.name,
                    change_pct=row.change_pct,
                    close=row.close,
                    volume=int(row.volume) if row.volume is not None else None,
                    pct_from_52w_high=pct_52,
                )
            )
        return rows

    async def near_52w_metrics(
        self,
        trading_date: date,
        *,
        lookback_days: int = 365,
        mid_sectors: list[str] | None = None,
        industry: str | None = None,
    ) -> list[Near52wStockRow]:
        start = trading_date - timedelta(days=lookback_days)
        high_sq = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).label("high_52w"),
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= trading_date)
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close"),
                DailyPriceModel.change_pct,
                high_sq.c.high_52w,
            )
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .join(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == SymbolModel.id)
                & (DailyPriceModel.trading_date == trading_date),
            )
            .join(high_sq, high_sq.c.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.is_not(None))
            .where(SymbolMetaModel.industry.is_not(None))
        )
        if mid_sectors is not None:
            stmt = stmt.where(SymbolMetaModel.sector.in_(mid_sectors))
        if industry is not None:
            stmt = stmt.where(SymbolMetaModel.industry == industry)
        stmt = stmt.order_by(SymbolMetaModel.sector, SymbolMetaModel.industry, SymbolModel.symbol)

        result = await self._session.execute(stmt)
        out: list[Near52wStockRow] = []
        for row in result.all():
            pct_52 = None
            high_52w = row.high_52w
            if row.close is not None and high_52w is not None and Decimal(str(high_52w)) != 0:
                pct_52 = (
                    (Decimal(str(row.close)) / Decimal(str(high_52w)) - Decimal(1)) * Decimal(100)
                ).quantize(Decimal("0.0001"))
            out.append(
                Near52wStockRow(
                    symbol=row.symbol,
                    name=row.name,
                    sector=row.sector,
                    industry=row.industry,
                    close=row.close,
                    change_pct=row.change_pct,
                    pct_from_52w_high=pct_52,
                    high_52w=high_52w,
                )
            )
        return out

    async def upsert_batch(self, rows: list[dict]) -> int:
        if not rows:
            return 0
        stmt = insert(DailyPriceModel).values(rows)
        changed = or_(
            DailyPriceModel.open.is_distinct_from(stmt.excluded.open),
            DailyPriceModel.high.is_distinct_from(stmt.excluded.high),
            DailyPriceModel.low.is_distinct_from(stmt.excluded.low),
            DailyPriceModel.close.is_distinct_from(stmt.excluded.close),
            DailyPriceModel.volume.is_distinct_from(stmt.excluded.volume),
            DailyPriceModel.prev_close.is_distinct_from(stmt.excluded.prev_close),
            DailyPriceModel.change_pct.is_distinct_from(stmt.excluded.change_pct),
        )
        stmt = stmt.on_conflict_do_update(
            constraint="uq_daily_prices_date_symbol",
            set_={
                "open": stmt.excluded.open,
                "high": stmt.excluded.high,
                "low": stmt.excluded.low,
                "close": stmt.excluded.close,
                "volume": stmt.excluded.volume,
                "prev_close": stmt.excluded.prev_close,
                "change_pct": stmt.excluded.change_pct,
            },
            where=changed,
        )
        result = await self._session.execute(stmt)
        return result.rowcount or 0


class SqlAlchemyDailyMetricsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_latest_asof(self) -> date | None:
        result = await self._session.execute(select(func.max(DailyMetricsModel.asof_date)))
        return result.scalar_one_or_none()

    async def get_symbol_metrics(
        self, symbol: str, asof: date | None = None
    ) -> ScreenerRow | None:
        asof = asof or await self.get_latest_asof()
        if asof is None:
            return None
        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                DailyMetricsModel.close,
                DailyMetricsModel.rs_rating,
                DailyMetricsModel.peer_rank,
                DailyMetricsModel.peer_count,
                DailyMetricsModel.ema_20,
                DailyMetricsModel.ema_50,
                DailyMetricsModel.sma_50,
                DailyMetricsModel.sma_200,
            )
            .join(DailyMetricsModel, DailyMetricsModel.symbol_id == SymbolModel.id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(SymbolModel.symbol == symbol.upper())
            .where(DailyMetricsModel.asof_date == asof)
        )
        row = (await self._session.execute(stmt)).one_or_none()
        if row is None:
            return None
        return _screener_from_row(row)

    async def screener(
        self,
        *,
        asof: date | None = None,
        rs_min: int | None = None,
        above_sma50: bool | None = None,
        above_sma200: bool | None = None,
        industry: str | None = None,
        sector: str | None = None,
        limit: int = 100,
    ) -> tuple[date | None, list[ScreenerRow]]:
        asof = asof or await self.get_latest_asof()
        if asof is None:
            return None, []

        stmt = (
            select(
                SymbolModel.symbol,
                SymbolModel.name,
                SymbolMetaModel.sector,
                SymbolMetaModel.industry,
                DailyMetricsModel.close,
                DailyMetricsModel.rs_rating,
                DailyMetricsModel.peer_rank,
                DailyMetricsModel.peer_count,
                DailyMetricsModel.ema_20,
                DailyMetricsModel.ema_50,
                DailyMetricsModel.sma_50,
                DailyMetricsModel.sma_200,
            )
            .join(DailyMetricsModel, DailyMetricsModel.symbol_id == SymbolModel.id)
            .outerjoin(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .where(DailyMetricsModel.asof_date == asof)
            .where(SymbolModel.is_active.is_(True))
        )
        if rs_min is not None:
            stmt = stmt.where(DailyMetricsModel.rs_rating >= rs_min)
        if industry is not None:
            stmt = stmt.where(SymbolMetaModel.industry == industry)
        if sector is not None:
            stmt = stmt.where(SymbolMetaModel.sector == sector)
        if above_sma50 is True:
            stmt = stmt.where(DailyMetricsModel.close > DailyMetricsModel.sma_50)
            stmt = stmt.where(DailyMetricsModel.sma_50.is_not(None))
        if above_sma200 is True:
            stmt = stmt.where(DailyMetricsModel.close > DailyMetricsModel.sma_200)
            stmt = stmt.where(DailyMetricsModel.sma_200.is_not(None))

        stmt = stmt.order_by(DailyMetricsModel.rs_rating.desc().nulls_last(), SymbolModel.symbol)
        stmt = stmt.limit(limit)
        result = await self._session.execute(stmt)
        return asof, [_screener_from_row(r) for r in result.all()]

    async def structure_universe(
        self,
        *,
        asof: date | None = None,
        mid_sectors: list[str] | None = None,
        industry: str | None = None,
        lookback_days: int = 365,
    ) -> tuple[date | None, list]:
        """Universe rows for sector-structure lenses: Near 52W + RS + SMA + multi-horizon returns."""
        from app.domain.entities import StructureStockRow

        asof = asof or await self.get_latest_asof()
        if asof is None:
            # Fall back to latest price date if metrics not computed yet
            price_asof = (
                await self._session.execute(select(func.max(DailyPriceModel.trading_date)))
            ).scalar_one_or_none()
            asof = price_asof
        if asof is None:
            return None, []

        dates_stmt = (
            select(DailyPriceModel.trading_date)
            .where(DailyPriceModel.trading_date <= asof)
            .distinct()
            .order_by(DailyPriceModel.trading_date.desc())
            .limit(22)
        )
        trade_dates = list((await self._session.execute(dates_stmt)).scalars().all())
        if not trade_dates:
            return None, []
        asof = trade_dates[0]
        date_1w = trade_dates[5] if len(trade_dates) > 5 else None
        date_1m = trade_dates[21] if len(trade_dates) > 21 else None

        start = asof - timedelta(days=lookback_days)
        high_sq = (
            select(
                DailyPriceModel.symbol_id,
                func.max(DailyPriceModel.high * DailyPriceModel.adj_factor).label("high_52w"),
            )
            .where(DailyPriceModel.trading_date >= start)
            .where(DailyPriceModel.trading_date <= asof)
            .group_by(DailyPriceModel.symbol_id)
            .subquery()
        )

        def _close_sq(label: str, d: date | None):
            if d is None:
                return None
            return (
                select(
                    DailyPriceModel.symbol_id,
                    (DailyPriceModel.close * DailyPriceModel.adj_factor).label(label),
                )
                .where(DailyPriceModel.trading_date == d)
                .subquery()
            )

        close_1w = _close_sq("close_1w", date_1w)
        close_1m = _close_sq("close_1m", date_1m)

        cols = [
            SymbolModel.symbol,
            SymbolModel.name,
            SymbolMetaModel.sector,
            SymbolMetaModel.industry,
            (DailyPriceModel.close * DailyPriceModel.adj_factor).label("close"),
            DailyPriceModel.change_pct,
            high_sq.c.high_52w,
            DailyMetricsModel.rs_rating,
            DailyMetricsModel.peer_rank,
            DailyMetricsModel.peer_count,
            DailyMetricsModel.sma_50,
            DailyMetricsModel.sma_200,
        ]
        if close_1w is not None:
            cols.append(close_1w.c.close_1w)
        if close_1m is not None:
            cols.append(close_1m.c.close_1m)

        stmt = (
            select(*cols)
            .join(SymbolMetaModel, SymbolMetaModel.symbol_id == SymbolModel.id)
            .join(
                DailyPriceModel,
                (DailyPriceModel.symbol_id == SymbolModel.id)
                & (DailyPriceModel.trading_date == asof),
            )
            .outerjoin(
                DailyMetricsModel,
                (DailyMetricsModel.symbol_id == SymbolModel.id)
                & (DailyMetricsModel.asof_date == asof),
            )
            .join(high_sq, high_sq.c.symbol_id == SymbolModel.id)
            .where(SymbolModel.is_active.is_(True))
            .where(SymbolMetaModel.sector.is_not(None))
            .where(SymbolMetaModel.industry.is_not(None))
        )
        if close_1w is not None:
            stmt = stmt.outerjoin(close_1w, close_1w.c.symbol_id == SymbolModel.id)
        if close_1m is not None:
            stmt = stmt.outerjoin(close_1m, close_1m.c.symbol_id == SymbolModel.id)
        if mid_sectors is not None:
            stmt = stmt.where(SymbolMetaModel.sector.in_(mid_sectors))
        if industry is not None:
            stmt = stmt.where(SymbolMetaModel.industry == industry)

        result = await self._session.execute(stmt)
        out: list[StructureStockRow] = []
        for row in result.all():
            close = row.close
            high_52w = row.high_52w
            pct_52 = None
            if close is not None and high_52w is not None and Decimal(str(high_52w)) != 0:
                pct_52 = (
                    (Decimal(str(close)) / Decimal(str(high_52w)) - Decimal(1)) * Decimal(100)
                ).quantize(Decimal("0.0001"))

            ret_1w = None
            ret_1m = None
            if close is not None and close_1w is not None:
                c1w = getattr(row, "close_1w", None)
                if c1w is not None and Decimal(str(c1w)) != 0:
                    ret_1w = (
                        (Decimal(str(close)) / Decimal(str(c1w)) - Decimal(1)) * Decimal(100)
                    ).quantize(Decimal("0.0001"))
            if close is not None and close_1m is not None:
                c1m = getattr(row, "close_1m", None)
                if c1m is not None and Decimal(str(c1m)) != 0:
                    ret_1m = (
                        (Decimal(str(close)) / Decimal(str(c1m)) - Decimal(1)) * Decimal(100)
                    ).quantize(Decimal("0.0001"))

            sma50 = row.sma_50
            sma200 = row.sma_200
            above50 = None
            above200 = None
            pct_vs50 = None
            pct_vs200 = None
            if close is not None and sma50 is not None and Decimal(str(sma50)) != 0:
                c = Decimal(str(close))
                s = Decimal(str(sma50))
                above50 = c > s
                pct_vs50 = ((c / s - Decimal(1)) * Decimal(100)).quantize(Decimal("0.0001"))
            if close is not None and sma200 is not None and Decimal(str(sma200)) != 0:
                c = Decimal(str(close))
                s = Decimal(str(sma200))
                above200 = c > s
                pct_vs200 = ((c / s - Decimal(1)) * Decimal(100)).quantize(Decimal("0.0001"))

            out.append(
                StructureStockRow(
                    symbol=row.symbol,
                    name=row.name,
                    sector=row.sector,
                    industry=row.industry,
                    close=close,
                    change_pct_1d=row.change_pct,
                    change_pct_1w=ret_1w,
                    change_pct_1m=ret_1m,
                    pct_from_52w_high=pct_52,
                    high_52w=high_52w,
                    rs_rating=row.rs_rating,
                    peer_rank=row.peer_rank,
                    peer_count=row.peer_count,
                    sma_50=sma50,
                    sma_200=sma200,
                    above_sma50=above50,
                    above_sma200=above200,
                    pct_vs_sma50=pct_vs50,
                    pct_vs_sma200=pct_vs200,
                )
            )
        return asof, out


def _screener_from_row(row) -> ScreenerRow:
    close = row.close
    sma50 = row.sma_50
    sma200 = row.sma_200
    above50 = None
    above200 = None
    if close is not None and sma50 is not None:
        above50 = Decimal(str(close)) > Decimal(str(sma50))
    if close is not None and sma200 is not None:
        above200 = Decimal(str(close)) > Decimal(str(sma200))
    return ScreenerRow(
        symbol=row.symbol,
        name=row.name,
        sector=row.sector,
        industry=row.industry,
        close=close,
        rs_rating=row.rs_rating,
        peer_rank=row.peer_rank,
        peer_count=row.peer_count,
        ema_20=row.ema_20,
        ema_50=row.ema_50,
        sma_50=sma50,
        sma_200=sma200,
        above_sma50=above50,
        above_sma200=above200,
    )


class SqlAlchemyNseFilingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def known_urls(self) -> set[str]:
        result = await self._session.execute(select(NseFilingModel.xbrl_url))
        return {row[0] for row in result.all()}

    async def symbols_since(self, since: date) -> list[str]:
        start = datetime.combine(since, datetime.min.time(), tzinfo=timezone(timedelta(hours=5, minutes=30)))
        return await self.symbols_since_ts(start)

    async def symbols_missing_quarter(self, since: date, limit: int = 400) -> list[str]:
        """Companies that filed results since `since` whose reported quarter has
        no sales figure stored yet. Shrinks as the numbers arrive."""
        result = await self._session.execute(
            text(
                """
                SELECT f.symbol FROM nse_filings f
                JOIN symbols s ON s.symbol = f.symbol AND s.is_active
                WHERE f.broadcast_at >= :since AND f.period_end IS NOT NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM fundamentals_period p
                      WHERE p.symbol_id = s.id AND p.period_type = 'Q'
                        AND p.period_end >= f.period_end AND p.sales_cr IS NOT NULL
                  )
                GROUP BY f.symbol ORDER BY max(f.broadcast_at) DESC LIMIT :limit
                """
            ),
            {"since": since, "limit": limit},
        )
        return [row[0] for row in result.all()]

    async def symbols_since_ts(self, since: datetime) -> list[str]:
        """Minute-precision variant of `symbols_since` -- used by the BSE
        results job, which runs on the same ~15min cadence as NSE detection
        itself; a day-granular cutoff would re-scan the whole day's filers
        on every cycle instead of only the ones new since the last check."""
        result = await self._session.execute(
            select(NseFilingModel.symbol)
            .where(NseFilingModel.broadcast_at.is_not(None))
            .where(NseFilingModel.broadcast_at >= since)
            .distinct()
        )
        return [row[0] for row in result.all() if row[0]]

    async def upsert(self, row: dict) -> None:
        payload = dict(row)
        payload.setdefault("id", uuid4())
        stmt = insert(NseFilingModel).values(payload)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_nse_filings_xbrl_url",
            set_={
                "symbol": stmt.excluded.symbol,
                "seq_number": stmt.excluded.seq_number,
                "period_end": stmt.excluded.period_end,
                "broadcast_at": stmt.excluded.broadcast_at,
                "consolidated": stmt.excluded.consolidated,
                "status": stmt.excluded.status,
                "error": stmt.excluded.error,
                "fetched_at": stmt.excluded.fetched_at,
            },
        )
        await self._session.execute(stmt)


class SqlAlchemyFundamentalsPeriodRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_yahoo_symbol_ids(self) -> set[UUID]:
        result = await self._session.execute(
            select(FundamentalsPeriodModel.symbol_id)
            .where(FundamentalsPeriodModel.source == "yahoo")
            .distinct()
        )
        return {row[0] for row in result.all()}

    async def upsert_batch(self, rows: list[dict]) -> int:
        if not rows:
            return 0
        # Postgres can't ON CONFLICT DO UPDATE the same row twice within one
        # statement -- if a caller's batch ever contains two rows for the
        # same (symbol_id, period_end, period_type, source), keep only the
        # last rather than crashing the whole batch (seen in practice: BSE
        # occasionally mirrors the same period label into two columns for
        # thinly-reported companies).
        dedup: dict[tuple, dict] = {}
        for row in rows:
            key = (row["symbol_id"], row["period_end"], row["period_type"], row.get("source"))
            dedup[key] = row
        payload = []
        for row in dedup.values():
            item = dict(row)
            item.setdefault("id", uuid4())
            payload.append(item)
        stmt = insert(FundamentalsPeriodModel).values(payload)
        stmt = stmt.on_conflict_do_update(
            constraint="uq_fundamentals_period_sym_end_type_src",
            set_={
                "fiscal_quarter": stmt.excluded.fiscal_quarter,
                "sales_cr": stmt.excluded.sales_cr,
                "operating_profit_cr": stmt.excluded.operating_profit_cr,
                "ebit_cr": stmt.excluded.ebit_cr,
                "ebitda_cr": stmt.excluded.ebitda_cr,
                "pat_cr": stmt.excluded.pat_cr,
                "eps_basic": stmt.excluded.eps_basic,
                "eps_diluted": stmt.excluded.eps_diluted,
                "equity_cr": stmt.excluded.equity_cr,
                "total_debt_cr": stmt.excluded.total_debt_cr,
                "total_assets_cr": stmt.excluded.total_assets_cr,
                "cash_cr": stmt.excluded.cash_cr,
                "cfo_cr": stmt.excluded.cfo_cr,
                "capex_cr": stmt.excluded.capex_cr,
                # COALESCE: BSE/NSE rows never carry these, so don't blank them.
                "receivables_cr": func.coalesce(
                    stmt.excluded.receivables_cr, FundamentalsPeriodModel.receivables_cr
                ),
                "interest_income_cr": func.coalesce(
                    stmt.excluded.interest_income_cr, FundamentalsPeriodModel.interest_income_cr
                ),
                "st_investments_cr": func.coalesce(
                    stmt.excluded.st_investments_cr, FundamentalsPeriodModel.st_investments_cr
                ),
                "fetched_at": stmt.excluded.fetched_at,
            },
        )
        await self._session.execute(stmt)
        return len(payload)


class SqlAlchemySyncRunRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_run(self, row: SyncRunModel) -> SyncRun:
        return SyncRun(
            id=row.id,
            job_type=row.job_type,
            status=row.status,
            started_at=row.started_at,
            finished_at=row.finished_at,
            records_processed=row.records_processed,
            error_message=row.error_message,
        )

    async def get_latest_success(self, job_type: str) -> SyncRun | None:
        stmt = (
            select(SyncRunModel)
            .where(SyncRunModel.job_type == job_type)
            .where(SyncRunModel.status == SyncJobStatus.SUCCESS.value)
            .order_by(SyncRunModel.finished_at.desc())
            .limit(1)
        )
        result = await self._session.execute(stmt)
        row = result.scalar_one_or_none()
        return self._to_run(row) if row else None

    async def get_latest(self, job_type: str) -> SyncRun | None:
        stmt = (
            select(SyncRunModel)
            .where(SyncRunModel.job_type == job_type)
            .order_by(SyncRunModel.started_at.desc())
            .limit(1)
        )
        result = await self._session.execute(stmt)
        row = result.scalar_one_or_none()
        return self._to_run(row) if row else None

    async def create(self, job_type: str) -> SyncRun:
        run = SyncRunModel(job_type=job_type, status=SyncJobStatus.RUNNING.value)
        self._session.add(run)
        await self._session.flush()
        return SyncRun(
            id=run.id,
            job_type=run.job_type,
            status=run.status,
            started_at=run.started_at,
            finished_at=run.finished_at,
            records_processed=run.records_processed,
            error_message=run.error_message,
        )

    async def complete_success(self, run_id: UUID, records: int) -> None:
        result = await self._session.execute(select(SyncRunModel).where(SyncRunModel.id == run_id))
        run = result.scalar_one()
        run.status = SyncJobStatus.SUCCESS.value
        run.finished_at = func.now()
        run.records_processed = records

    async def complete_failed(self, run_id: UUID, error: str) -> None:
        result = await self._session.execute(select(SyncRunModel).where(SyncRunModel.id == run_id))
        run = result.scalar_one()
        run.status = SyncJobStatus.FAILED.value
        run.finished_at = func.now()
        run.error_message = error

    async def reap_stale(self, *, older_than_minutes: int) -> int:
        """Mark orphaned `running` rows as failed -- the process that owned them died
        (container restart, laptop sleep killing Docker) without ever calling
        complete_failed, which otherwise leaves them blocking retry logic forever."""
        cutoff = func.now() - text(f"interval '{int(older_than_minutes)} minutes'")
        stmt = (
            update(SyncRunModel)
            .where(SyncRunModel.status == SyncJobStatus.RUNNING.value)
            .where(SyncRunModel.started_at < cutoff)
            .values(
                status=SyncJobStatus.FAILED.value,
                finished_at=func.now(),
                error_message="reaped: orphaned running row (process died mid-run)",
            )
        )
        result = await self._session.execute(stmt)
        return result.rowcount or 0
