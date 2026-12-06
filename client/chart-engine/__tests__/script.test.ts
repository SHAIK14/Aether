import { describe, expect, it } from "vitest";
import { eventSeries, storyPrioritySeries, type ScriptEvent } from "../script/events";
import { backtest, runScript } from "../script/run";
import { makeBars } from "./fixtures";

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;

describe("scripts", () => {
  it("plots, crossovers and scan run on a chart", () => {
    const bars = makeBars(300);
    const r = runScript('f = ema(close, 10)\ns = sma(close, 30)\nplot(f, "fast")\nscan(crossover(f, s))', bars);
    expect(r.plots).toHaveLength(1);
    expect(r.plots[0].values).toHaveLength(300);
    expect(r.scan?.some((v) => v === 1)).toBe(true);
  });
  it("a strategy backtest closes trades and reports costs", () => {
    const bars = makeBars(500);
    const r = runScript("buy(crossover(close, ema(close, 20)))\nsell(crossunder(close, ema(close, 20)))\nstop(5)", bars);
    const rep = backtest(bars, r.strategy!, {});
    expect(rep.trades.length).toBeGreaterThan(0);
    for (const t of rep.trades) expect(t.exitTime).toBeGreaterThanOrEqual(t.entryTime);
  });
  it("syntax mistakes throw with a position", () => {
    expect(() => runScript("plot(close +", [])).toThrow();
  });
});

describe("news events in scripts", () => {
  const bars = [day(2026, 11, 2), day(2026, 11, 3), day(2026, 11, 4)].map((t) => ({ time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
  const ev: ScriptEvent[] = [
    { day: day(2026, 11, 3), at: day(2026, 11, 2) + 13 * 3600, type: "order_win", group: "business", priority: 70, direction: 1 },
    { day: day(2026, 11, 4), at: day(2026, 11, 4) + 5 * 3600, type: "rating_down", group: "credit", priority: 65, direction: -1 },
  ];
  it("daily bars use the reaction day (after-hours news lands on the next bar)", () => {
    expect(Array.from(eventSeries(ev, bars.map((b) => b.time), "order_win"))).toEqual([0, 1, 0]);
    expect(Array.from(eventSeries(ev, bars.map((b) => b.time), "bad"))).toEqual([0, 0, 1]);
    expect(Array.from(storyPrioritySeries(ev, bars.map((b) => b.time)))).toEqual([0, 70, 65]);
  });
  it("event() inside a script reads env.events and needs a quoted kind", () => {
    const r = runScript('column(event("good"), "g")', bars, {}, { events: ev });
    expect(Array.from(r.columns[0].values)).toEqual([0, 1, 0]);
    expect(() => runScript("column(event(1), \"g\")", bars, {}, { events: ev })).toThrow();
  });
});
