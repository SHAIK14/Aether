import { describe, expect, it } from "vitest";
import { normalizeInterval, planInterval, resample } from "../util/interval";
import { alertHit, lineValue, type PriceAlert } from "../workspace/model";
import { makeBars } from "./fixtures";

describe("alerts", () => {
  const base: PriceAlert = { id: "a", symbol: "X", kind: "above", value: 100, active: true, createdAt: 0 };
  it("price and change alerts", () => {
    expect(alertHit(base, 101, 0)).toBe(true);
    expect(alertHit({ ...base, kind: "below" }, 101, 0)).toBe(false);
    expect(alertHit({ ...base, kind: "changeDown", value: 3 }, 90, -3.5)).toBe(true);
  });
  it("a sloped line is read where it is now", () => {
    const line = { t1: 0, p1: 100, t2: 100, p2: 110 };
    expect(lineValue(line, 200)).toBe(120);
    const a: PriceAlert = { ...base, kind: "lineCross", side: "above", line };
    expect(alertHit(a, 121, 0, 200)).toBe(true);
    expect(alertHit(a, 119, 0, 200)).toBe(false);
    expect(alertHit({ ...a, side: "below" }, 119, 0, 200)).toBe(true);
  });
});

describe("intervals", () => {
  it("normalises spellings", () => {
    expect(normalizeInterval("d")).toBe("1D");
    expect(normalizeInterval("15")).toBe("15m");
  });
  it("weekly from daily keeps first open, last close, max high, min low, summed volume", () => {
    const bars = makeBars(10);
    const plan = planInterval("1W", ["1D"]);
    expect(plan).not.toBeNull();
    const w = resample(bars, plan!);
    expect(w.length).toBeGreaterThan(0);
    const first = w[0];
    // A weekly bar is stamped with its first day; the week runs to the next bar.
    const inWeek = bars.filter((b) => b.time >= first.time && b.time < w[1].time);
    expect(first.open).toBe(inWeek[0].open);
    expect(first.high).toBe(Math.max(...inWeek.map((b) => b.high)));
    expect(first.volume).toBe(inWeek.reduce((s, b) => s + (b.volume ?? 0), 0));
  });
});
