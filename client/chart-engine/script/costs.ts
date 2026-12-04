/** Indian equity trading costs (NSE). Same model as the server
 * (server/app/application/services/script/costs.py). Rates as of 2025, all editable.
 *
 *   STT          delivery 0.1% buy and sell · intraday 0.025% on sell
 *   Exchange     0.00297% each side (NSE)
 *   SEBI fee     ₹10 per crore (0.0001%) each side
 *   Stamp duty   delivery 0.015% on buy · intraday 0.003% on buy
 *   GST          18% on brokerage + exchange + SEBI
 *   DP charge    ≈ ₹15.93 per stock sold from delivery
 *   Brokerage    per order: flat ₹ and/or % (capped)
 *   Slippage     % worse fill on every order */

export interface CostModel {
  product: "delivery" | "intraday";
  brokerageFlat: number;
  brokeragePct: number;
  brokerageCap: number;
  slippagePct: number;
  /** Leave null to use the product's standard rate. */
  sttPct: number | null;
  exchangePct: number;
  sebiPct: number;
  stampPct: number | null;
  gstPct: number;
  dpCharge: number | null;
}

export const DEFAULT_COSTS: CostModel = {
  product: "delivery",
  brokerageFlat: 0,
  brokeragePct: 0,
  brokerageCap: 20,
  slippagePct: 0.05,
  sttPct: null,
  exchangePct: 0.00297,
  sebiPct: 0.0001,
  stampPct: null,
  gstPct: 18,
  dpCharge: null,
};

/** No costs at all (the old "gross" result). */
export const NO_COSTS: CostModel = { ...DEFAULT_COSTS, slippagePct: 0, sttPct: 0, exchangePct: 0, sebiPct: 0, stampPct: 0, gstPct: 0, dpCharge: 0 };

function brokerage(c: CostModel, value: number): number {
  let b = c.brokerageFlat;
  if (c.brokeragePct) {
    const p = (value * c.brokeragePct) / 100;
    b += c.brokerageCap > 0 ? Math.min(p, c.brokerageCap) : p;
  }
  return b;
}

/** ₹ charges for one round trip. */
export function roundTripCharges(c: CostModel, buyValue: number, sellValue: number): number {
  const delivery = c.product !== "intraday";
  const stt = c.sttPct ?? (delivery ? 0.1 : 0.025);
  const stamp = c.stampPct ?? (delivery ? 0.015 : 0.003);
  const dp = c.dpCharge ?? (delivery ? 15.93 : 0);
  const brk = brokerage(c, buyValue) + brokerage(c, sellValue);
  const sttAmt = delivery ? ((buyValue + sellValue) * stt) / 100 : (sellValue * stt) / 100;
  const exch = ((buyValue + sellValue) * c.exchangePct) / 100;
  const sebi = ((buyValue + sellValue) * c.sebiPct) / 100;
  const gst = ((brk + exch + sebi) * c.gstPct) / 100;
  return brk + sttAmt + exch + sebi + (buyValue * stamp) / 100 + gst + dp;
}

export function fillPrice(c: CostModel, price: number, buying: boolean): number {
  const s = c.slippagePct / 100;
  return buying ? price * (1 + s) : price * (1 - s);
}

/** Wire format for the server's portfolio test. */
export function costsToServer(c: CostModel): Record<string, unknown> {
  return {
    product: c.product,
    brokerage_flat: c.brokerageFlat,
    brokerage_pct: c.brokeragePct,
    brokerage_cap: c.brokerageCap,
    slippage_pct: c.slippagePct,
    stt_pct: c.sttPct,
    exchange_pct: c.exchangePct,
    sebi_pct: c.sebiPct,
    stamp_pct: c.stampPct,
    gst_pct: c.gstPct,
    dp_charge: c.dpCharge,
  };
}
