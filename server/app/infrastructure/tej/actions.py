"""TejHQ corp actions from Hugging Face — bonus/split/rights/dividend/demerger."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

import pandas as pd
import pyarrow.parquet as pq
from huggingface_hub import hf_hub_download
from huggingface_hub.errors import EntryNotFoundError, HfHubHTTPError

try:
    from huggingface_hub.errors import RemoteEntryNotFoundError
except ImportError:
    RemoteEntryNotFoundError = EntryNotFoundError  # type: ignore[misc, assignment]

from app.application.services.adj_factor import parse_rights_issue_price, price_factor_for_action

HF_REPO = "tejhq/indian-markets"
# Demerger rarely has ratios in Tej — still ingest for ledger; apply only when factor known.
KEEP = frozenset({"bonus", "split", "rights", "dividend", "demerger"})


@dataclass(frozen=True, slots=True)
class TejAction:
    symbol: str
    ex_date: date
    kind: str
    ratio_num: Decimal | None
    ratio_den: Decimal | None
    face_from: Decimal | None
    face_to: Decimal | None
    cash_amount: Decimal | None
    issue_price: Decimal | None
    price_factor: Decimal  # provisional; dividend/rights recompute at apply with prev_close
    raw_subject: str | None


class TejActionsClient:
    def load_years(self, years: list[int]) -> list[TejAction]:
        out: list[TejAction] = []
        for year in years:
            df = self._year(year)
            if df is None or df.empty:
                continue
            for row in df.itertuples(index=False):
                kind = str(getattr(row, "type", "") or "").strip().lower()
                if kind not in KEEP:
                    continue
                symbol = str(getattr(row, "symbol", "") or "").strip().upper()
                ex = getattr(row, "ex_date", None)
                if not symbol or ex is None:
                    continue
                if hasattr(ex, "date"):
                    ex = ex.date()
                cash = _d(getattr(row, "cash_amount", None))
                face_from = _d(getattr(row, "face_value_from", None))
                face_to = _d(getattr(row, "face_value_to", None))
                ratio_num = _d(getattr(row, "ratio_num", None))
                ratio_den = _d(getattr(row, "ratio_den", None))
                raw = str(getattr(row, "raw_subject", "") or "")[:500] or None
                issue = None
                if kind == "rights":
                    issue = parse_rights_issue_price(raw, face=face_from)
                # Provisional factor (no prev_close yet for dividend/rights)
                factor = price_factor_for_action(
                    kind=kind,
                    ratio_num=ratio_num,
                    ratio_den=ratio_den,
                    face_from=face_from,
                    face_to=face_to,
                    cash_amount=cash,
                    issue_price=issue,
                    prev_close=None,
                )
                if kind in {"dividend", "rights"}:
                    # Keep row even if factor needs prev_close at apply time
                    if kind == "dividend" and (cash is None or cash <= 0):
                        continue
                    if kind == "rights" and (ratio_num is None or ratio_den is None or issue is None):
                        continue
                    if factor is None:
                        factor = Decimal("1")
                elif kind == "demerger":
                    if factor is None:
                        factor = Decimal("1")  # ledger only until ratio appears
                elif factor is None or factor <= 0 or factor == 1:
                    continue
                out.append(
                    TejAction(
                        symbol=symbol,
                        ex_date=ex,
                        kind=kind,
                        ratio_num=ratio_num,
                        ratio_den=ratio_den,
                        face_from=face_from,
                        face_to=face_to,
                        cash_amount=cash,
                        issue_price=issue,
                        price_factor=factor,
                        raw_subject=raw,
                    )
                )
        return out

    def _year(self, year: int) -> pd.DataFrame | None:
        rel = f"actions/nse_{year}.parquet"
        try:
            local = hf_hub_download(HF_REPO, rel, repo_type="dataset")
        except (EntryNotFoundError, RemoteEntryNotFoundError, HfHubHTTPError) as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status == 404 or "404" in str(exc) or "Entry Not Found" in str(exc):
                return None
            raise
        return pq.read_table(local).to_pandas()


def _d(v) -> Decimal | None:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    try:
        return Decimal(str(v))
    except Exception:
        return None
