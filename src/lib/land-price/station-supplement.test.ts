import { describe, expect, it } from "vitest";
import { periodIndex, supplementStation, type SupplementTrade } from "./station-supplement";

const END = periodIndex(2026, 2);
const trade = (price: number, quartersAgo = 0): SupplementTrade => ({
  hash: `h${price}-${quartersAgo}`,
  period: END - quartersAgo,
  price,
  townKey: "13101:神田錦町",
});
const run = (publicPrices: number[], trades: SupplementTrade[]) =>
  supplementStation({
    publicPrices,
    trades,
    endPeriod: END,
    adjustment12: "raw",
    adjustment20: "raw",
    priceFor: (t) => t.price,
  });

describe("supplementStation", () => {
  it("2地点に1取引で参考中央値150000", () => {
    const r = run([100000, 400000], [trade(150000)]);
    expect(r.displayMedian).toBe(150000);
    expect(r.displayCount).toBe(3);
    expect(r.tradeCount).toBe(1);
    expect(r.tradeWindowQuarters).toBe(12);
    expect(r.tradeEnd).toBe("2026Q2");
  });
  it("0地点に3取引", () => {
    const r = run([], [trade(90000), trade(110000), trade(130000)]);
    expect(r.displayMedian).toBe(110000);
    expect(r.displayCount).toBe(3);
  });
  it("1地点に2取引・偶数中央値", () => {
    const r = run([100000], [trade(150000), trade(200000)]);
    expect(r.displayMedian).toBe(150000);
    expect(r.displayCount).toBe(3);
  });
  it("3地点以上は取引があっても不変", () => {
    const r = run([100000, 200000, 300000], [trade(1), trade(2), trade(3)]);
    expect(r.displayMedian).toBe(200000);
    expect(r.tradeCount).toBe(0);
    expect(r.tradeAdjustment).toBe("none");
  });
  it("1地点に1取引は未達で部分採用しない", () => {
    const r = run([100000], [trade(150000)]);
    expect(r.displayMedian).toBe(100000);
    expect(r.displayCount).toBe(1);
    expect(r.tradeCount).toBe(0);
    expect(r.candidate12).toBe(1);
  });
  it("0地点に2取引は未達で灰色のまま", () => {
    const r = run([], [trade(90000), trade(110000)]);
    expect(r.displayMedian).toBeNull();
    expect(r.displayCount).toBe(0);
  });
  it("期間境界: 11期前は3年内、12・19期前は5年のみ、20期前と未来は除外", () => {
    const r = run(
      [],
      [
        trade(100000, 11),
        trade(110000, 12),
        trade(120000, 19),
        trade(130000, 20),
        trade(140000, -1),
      ],
    );
    expect(r.candidate12).toBe(1);
    expect(r.candidate20).toBe(3);
    expect(r.tradeWindowQuarters).toBe(20);
    expect(r.displayMedian).toBe(110000);
  });
  it("3年で足りれば古い取引は不使用", () => {
    const r = run([100000, 400000], [trade(150000, 0), trade(999999, 15)]);
    expect(r.tradeWindowQuarters).toBe(12);
    expect(r.tradeCount).toBe(1);
    expect(r.displayMedian).toBe(150000);
  });
  it("5年へ移る際に12期分を二重に足さない", () => {
    const r = run([], [trade(100000, 0), trade(110000, 5), trade(120000, 13)]);
    expect(r.tradeCount).toBe(3);
    expect(r.displayCount).toBe(3);
  });
  it("入力順を変えても同値で元の配列を破壊しない", () => {
    const trades = [trade(130000, 2), trade(90000, 0), trade(110000, 1)];
    const before = [...trades];
    const a = run([], trades);
    const b = run([], [...trades].reverse());
    expect(a.displayMedian).toBe(b.displayMedian);
    expect(trades).toEqual(before);
  });
});
