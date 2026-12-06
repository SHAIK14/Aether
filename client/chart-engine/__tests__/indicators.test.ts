import { describe, expect, it } from "vitest";
import "../indicators/builtin";
import { listIndicators } from "../indicators/registry";
import type { Params } from "../indicators/registry";
import { makeBars } from "./fixtures";

const ctx = { up: "#16a34a", down: "#dc2626", symbol: "TEST" };
const defaults = (id: string): Params => Object.fromEntries((listIndicators().find((d) => d.id === id)?.params ?? []).map((p) => [p.key, p.default])) as Params;

describe("every built-in indicator", () => {
  const all = listIndicators();
  it("has at least 70 indicators registered", () => {
    expect(all.length).toBeGreaterThanOrEqual(70);
  });
  for (const def of all) {
    it(`${def.id}: computes on normal, empty and tiny data without throwing`, () => {
      const p = defaults(def.id);
      for (const n of [0, 1, 3, 400]) {
        const out = def.compute(makeBars(n), p, ctx);
        expect(Array.isArray(out.lines)).toBe(true);
        for (const line of out.lines) {
          expect(line.points.length).toBeLessThanOrEqual(Math.max(n, 1) * 4);
          for (const pt of line.points) expect(Number.isFinite(pt.time)).toBe(true);
        }
      }
    });
  }
  it("all of them together on 5,000 bars stay within the speed budget", () => {
    const bars = makeBars(5000);
    const t0 = performance.now();
    for (const def of all) def.compute(bars, defaults(def.id), ctx);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(4000); // budget for ~75 indicators; a single chart uses far fewer
  });
});
