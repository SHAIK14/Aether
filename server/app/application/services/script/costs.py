"""Indian equity trading costs (NSE), the same model as client/chart-engine/script/costs.ts.

Rates as of 2025; every one is editable from the strategy tester.
- STT: delivery 0.1% on buy and sell; intraday 0.025% on sell
- Exchange transaction charge (NSE): 0.00297% each side
- SEBI fee: ₹10 per crore (0.0001%) each side
- Stamp duty: delivery 0.015% on buy; intraday 0.003% on buy
- GST: 18% on brokerage + exchange charge + SEBI fee
- DP charge: about ₹15.93 per stock sold from delivery (depository, incl. GST)
- Brokerage: per order, flat ₹ or % (many brokers charge 0 for delivery)
- Slippage: a % worse fill on every order
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class CostModel:
    product: str = "delivery"  # delivery | intraday
    brokerage_flat: float = 0.0  # ₹ per order
    brokerage_pct: float = 0.0  # % per order (capped by brokerage_cap when > 0)
    brokerage_cap: float = 20.0
    slippage_pct: float = 0.05
    stt_pct: float | None = None
    exchange_pct: float = 0.00297
    sebi_pct: float = 0.0001
    stamp_pct: float | None = None
    gst_pct: float = 18.0
    dp_charge: float | None = None

    @staticmethod
    def from_dict(d: dict | None) -> CostModel:
        if not d:
            return CostModel()
        known = {k: v for k, v in d.items() if k in CostModel.__dataclass_fields__}
        return CostModel(**known)

    def to_dict(self) -> dict:
        return asdict(self)

    @property
    def delivery(self) -> bool:
        return self.product != "intraday"

    def _brokerage(self, value: float) -> float:
        b = self.brokerage_flat
        if self.brokerage_pct:
            pct = value * self.brokerage_pct / 100
            b += min(pct, self.brokerage_cap) if self.brokerage_cap > 0 else pct
        return b

    def charges(self, buy_value: float, sell_value: float) -> float:
        """₹ charges for one round trip (buy then sell)."""
        stt = self.stt_pct if self.stt_pct is not None else (0.1 if self.delivery else 0.025)
        stamp = self.stamp_pct if self.stamp_pct is not None else (0.015 if self.delivery else 0.003)
        dp = self.dp_charge if self.dp_charge is not None else (15.93 if self.delivery else 0.0)
        brokerage = self._brokerage(buy_value) + self._brokerage(sell_value)
        stt_amt = (buy_value + sell_value) * stt / 100 if self.delivery else sell_value * stt / 100
        exch = (buy_value + sell_value) * self.exchange_pct / 100
        sebi = (buy_value + sell_value) * self.sebi_pct / 100
        gst = (brokerage + exch + sebi) * self.gst_pct / 100
        return brokerage + stt_amt + exch + sebi + buy_value * stamp / 100 + gst + dp

    def fill(self, price: float, buying: bool) -> float:
        s = self.slippage_pct / 100
        return price * (1 + s) if buying else price * (1 - s)
