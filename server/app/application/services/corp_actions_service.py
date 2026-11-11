"""Ingest Tej corp actions and stamp adj_factor on daily_prices."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.adj_factor import price_factor_for_action
from app.domain.entities import SyncJobType
from app.domain.repositories import SymbolRepository, SyncRunRepository
from app.infrastructure.persistence.models import CorpActionModel, DailyPriceModel
from app.infrastructure.tej.actions import TejActionsClient


@dataclass(slots=True)
class CorpActionsResult:
    actions: int
    symbols_touched: int
    rows_updated: int


class CorpActionsService:
    def __init__(
        self,
        session: AsyncSession,
        symbols: SymbolRepository,
        sync_runs: SyncRunRepository,
        client: TejActionsClient | None = None,
    ) -> None:
        self._session = session
        self._symbols = symbols
        self._sync_runs = sync_runs
        self._client = client or TejActionsClient()

    async def ingest(self, *, from_year: int = 2015, to_year: int | None = None) -> CorpActionsResult:
        import asyncio

        run = await self._sync_runs.create(SyncJobType.CORP_ACTIONS.value)
        await self._session.commit()
        to_year = to_year or date.today().year
        try:
            years = list(range(from_year, to_year + 1))
            actions = await asyncio.to_thread(self._client.load_years, years)
            id_map = await self._symbols.get_active_symbol_id_map()
            payload = []
            seen: set[tuple] = set()
            for a in actions:
                key = (a.symbol, a.ex_date, a.kind, a.raw_subject or "")
                if key in seen:
                    continue
                seen.add(key)
                payload.append(
                    {
                        "id": uuid4(),
                        "symbol": a.symbol,
                        "symbol_id": id_map.get(a.symbol),
                        "ex_date": a.ex_date,
                        "kind": a.kind,
                        "ratio_num": a.ratio_num,
                        "ratio_den": a.ratio_den,
                        "face_from": a.face_from,
                        "face_to": a.face_to,
                        "cash_amount": a.cash_amount,
                        "issue_price": a.issue_price,
                        "price_factor": a.price_factor,
                        "raw_subject": a.raw_subject,
                        "source": "tej",
                    }
                )
            if payload:
                for i in range(0, len(payload), 500):
                    chunk = payload[i : i + 500]
                    stmt = insert(CorpActionModel).values(chunk)
                    stmt = stmt.on_conflict_do_update(
                        constraint="uq_corp_actions_row",
                        set_={
                            "price_factor": stmt.excluded.price_factor,
                            "symbol_id": stmt.excluded.symbol_id,
                            "ratio_num": stmt.excluded.ratio_num,
                            "ratio_den": stmt.excluded.ratio_den,
                            "face_from": stmt.excluded.face_from,
                            "face_to": stmt.excluded.face_to,
                            "cash_amount": stmt.excluded.cash_amount,
                            "issue_price": stmt.excluded.issue_price,
                        },
                    )
                    await self._session.execute(stmt)
                await self._session.commit()

            touched, updated = await self.apply_factors()
            await self._sync_runs.complete_success(run.id, updated)
            await self._session.commit()
            return CorpActionsResult(actions=len(payload), symbols_touched=touched, rows_updated=updated)
        except Exception as exc:
            await self._session.rollback()
            await self._sync_runs.complete_failed(run.id, str(exc)[:400])
            await self._session.commit()
            raise

    async def apply_factors(self, symbol_ids: set[UUID] | None = None) -> tuple[int, int]:
        """Stamp adj_factor via set-based SQL (affected symbols only)."""
        if symbol_ids is not None and not symbol_ids:
            return 0, 0

        action_stmt = select(CorpActionModel).where(
            CorpActionModel.symbol_id.is_not(None),
            CorpActionModel.kind.in_(("bonus", "split", "rights", "demerger")),
        )
        if symbol_ids is not None:
            action_stmt = action_stmt.where(CorpActionModel.symbol_id.in_(symbol_ids))
        rows = (await self._session.execute(action_stmt)).scalars().all()

        events: list[dict] = []
        for r in rows:
            fac = self._resolve(r, None)
            if fac is None or fac <= 0 or fac == 1:
                continue
            events.append({"sid": r.symbol_id, "ex": r.ex_date, "fac": float(fac)})

        # Dividends need the actual price level (prev close) to turn a cash
        # amount into a ratio -- bonus/split/rights/demerger are pure ratios
        # and don't. One set-based LATERAL join gets every dividend's prev
        # close in a single query instead of ~14k round trips.
        scope_clause = ""
        params: dict[str, object] = {}
        if symbol_ids is not None:
            scope_clause = "AND ca.symbol_id = ANY(:scope_sids)"
            params["scope_sids"] = sorted(symbol_ids, key=str)
        div_rows = (
            await self._session.execute(
                text(
                    f"""
                    SELECT ca.symbol_id, ca.ex_date, ca.cash_amount, dp.close AS prev_close
                    FROM corp_actions ca
                    JOIN LATERAL (
                        SELECT close FROM daily_prices dp2
                        WHERE dp2.symbol_id = ca.symbol_id AND dp2.trading_date < ca.ex_date
                        ORDER BY dp2.trading_date DESC
                        LIMIT 1
                    ) dp ON true
                    WHERE ca.kind = 'dividend'
                      AND ca.symbol_id IS NOT NULL
                      AND ca.cash_amount IS NOT NULL
                      {scope_clause}
                    """
                ),
                params,
            )
        ).all()
        for sid, ex_date, cash_amount, prev_close in div_rows:
            fac = price_factor_for_action(
                kind="dividend",
                ratio_num=None,
                ratio_den=None,
                face_from=None,
                face_to=None,
                cash_amount=cash_amount,
                prev_close=prev_close,
            )
            if fac is None or fac <= 0 or fac == 1:
                continue
            events.append({"sid": sid, "ex": ex_date, "fac": float(fac)})

        if not events:
            return 0, 0

        sids = sorted({e["sid"] for e in events}, key=str)
        await self._session.execute(
            text(
                """
                CREATE TEMP TABLE _adj_evt (
                    symbol_id uuid NOT NULL,
                    ex_date date NOT NULL,
                    factor double precision NOT NULL
                ) ON COMMIT PRESERVE ROWS
                """
            )
        )
        for i in range(0, len(events), 1000):
            await self._session.execute(
                text("INSERT INTO _adj_evt (symbol_id, ex_date, factor) VALUES (:sid, :ex, :fac)"),
                events[i : i + 1000],
            )
        await self._session.execute(text("CREATE INDEX IF NOT EXISTS _adj_evt_sid ON _adj_evt (symbol_id, ex_date)"))
        await self._session.commit()

        sids = sorted({e["sid"] for e in events}, key=str)
        updated = 0
        for i in range(0, len(sids), 40):
            batch = sids[i : i + 40]
            result = await self._session.execute(
                text(
                    """
                    UPDATE daily_prices dp
                    SET adj_factor = sub.prod
                    FROM (
                        SELECT dp2.symbol_id,
                               dp2.trading_date,
                               COALESCE(
                                   ROUND(EXP(SUM(LN(e.factor)))::numeric, 10),
                                   1::numeric
                               ) AS prod
                        FROM daily_prices dp2
                        LEFT JOIN _adj_evt e
                          ON e.symbol_id = dp2.symbol_id
                         AND e.ex_date > dp2.trading_date
                        WHERE dp2.symbol_id = ANY(:sids)
                        GROUP BY dp2.symbol_id, dp2.trading_date
                    ) sub
                    WHERE dp.symbol_id = sub.symbol_id
                      AND dp.trading_date = sub.trading_date
                      AND dp.adj_factor IS DISTINCT FROM sub.prod
                    """
                ),
                {"sids": batch},
            )
            updated += result.rowcount or 0
            await self._session.commit()
        await self._session.execute(text("DROP TABLE IF EXISTS _adj_evt"))
        await self._session.commit()
        return len(sids), updated

    def _resolve(self, ev: CorpActionModel, prev: Decimal | None) -> Decimal | None:
        kind = (ev.kind or "").lower()
        if kind in {"bonus", "split", "demerger"}:
            return price_factor_for_action(
                kind=kind,
                ratio_num=ev.ratio_num,
                ratio_den=ev.ratio_den,
                face_from=ev.face_from,
                face_to=ev.face_to,
            )
        if kind in {"dividend", "rights"}:
            return price_factor_for_action(
                kind=kind,
                ratio_num=ev.ratio_num,
                ratio_den=ev.ratio_den,
                face_from=ev.face_from,
                face_to=ev.face_to,
                cash_amount=ev.cash_amount,
                issue_price=ev.issue_price,
                prev_close=prev,
            )
        return None
