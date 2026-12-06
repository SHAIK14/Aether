import { describe, expect, it } from "vitest";
import { ema, highest, lowest, rma, sma, stdev } from "../indicators/math";

const close = (xs: number[]) => xs;

describe("moving averages and stats", () => {
  it("sma waits for a full window, then averages", () => {
    const r = Array.from(sma(close([1, 2, 3, 4, 5]), 3));
    expect(r.slice(0, 2)).toEqual([null, null]); // warm-up is null: no invented values
    expect(r.slice(2)).toEqual([2, 3, 4]);
  });
  it("ema starts from the sma of its first window", () => {
    const r = Array.from(ema(close([1, 2, 3, 4, 5]), 3));
    expect(r[2]).toBeCloseTo(2);
    expect(r[3]).toBeCloseTo(3);
    expect(r[4]).toBeCloseTo(4);
  });
  it("rma (Wilder) is an ema with alpha 1/n", () => {
    const r = Array.from(rma(close([2, 4, 6, 8]), 2));
    expect(r[1]).toBeCloseTo(3);
    expect(r[2]).toBeCloseTo(4.5);
  });
  it("stdev is the population standard deviation", () => {
    expect(Array.from(stdev(close([2, 4, 4, 4, 5, 5, 7, 9]), 8))[7]).toBeCloseTo(2);
  });
  it("highest and lowest look back n bars including this one", () => {
    expect(Array.from(highest(close([1, 5, 2, 3]), 2)).slice(1)).toEqual([5, 5, 3]);
    expect(Array.from(lowest(close([1, 5, 2, 3]), 2)).slice(1)).toEqual([1, 2, 2]);
  });
});
