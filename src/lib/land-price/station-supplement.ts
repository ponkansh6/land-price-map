import { median } from "./median.ts";

import type { TradeAdjustment } from "./schema.ts";
export type { TradeAdjustment };

export type SupplementTrade = {
  hash: string;
  /** year * 4 + quarter - 1 */
  period: number;
  /** adjusted unit price (yen/m2), already rounded */
  price: number;
  townKey: string;
};

export type SupplementResult = {
  displayCount: number;
  displayMedian: number | null;
  tradeCount: number;
  tradeWindowQuarters: 0 | 12 | 20;
  tradeEnd: string;
  tradeAdjustment: TradeAdjustment;
  candidate12: number;
  candidate20: number;
  adopted: SupplementTrade[];
};

export function periodIndex(year: number, quarter: number): number {
  return year * 4 + quarter - 1;
}
export function periodLabel(period: number): string {
  return `${Math.floor(period / 4)}Q${(period % 4) + 1}`;
}

/**
 * Plan 05 §6.1: supplement a station with <=2 public points using land
 * trades when public + trades reaches 3. Tries the last 12 quarters first,
 * then re-extracts from the original set for 20 quarters (no double count).
 * Partial adoption never happens: below 3 the original stats are kept.
 */
export function supplementStation(args: {
  publicPrices: number[];
  trades: SupplementTrade[];
  endPeriod: number;
  adjustment12: TradeAdjustment;
  adjustment20: TradeAdjustment;
  /** price of a trade under the adjustment chosen for a window */
  priceFor: (trade: SupplementTrade, windowQuarters: 12 | 20) => number;
}): SupplementResult {
  const { publicPrices, trades, endPeriod } = args;
  const inWindow = (quarters: number) =>
    trades.filter((t) => t.period <= endPeriod && t.period > endPeriod - quarters);
  const candidate12 = inWindow(12).length;
  const candidate20 = inWindow(20).length;
  const base: SupplementResult = {
    displayCount: publicPrices.length,
    displayMedian: median(publicPrices),
    tradeCount: 0,
    tradeWindowQuarters: 0,
    tradeEnd: "",
    tradeAdjustment: "none",
    candidate12,
    candidate20,
    adopted: [],
  };
  if (publicPrices.length >= 3) return base;
  for (const quarters of [12, 20] as const) {
    const adopted = inWindow(quarters);
    if (publicPrices.length + adopted.length < 3) continue;
    const adoptedPriced = adopted.map((t) => ({ ...t, price: args.priceFor(t, quarters) }));
    return {
      displayCount: publicPrices.length + adopted.length,
      displayMedian: median([...publicPrices, ...adoptedPriced.map((t) => t.price)]),
      tradeCount: adopted.length,
      tradeWindowQuarters: quarters,
      tradeEnd: periodLabel(endPeriod),
      tradeAdjustment: quarters === 12 ? args.adjustment12 : args.adjustment20,
      candidate12,
      candidate20,
      adopted: adoptedPriced,
    };
  }
  return base;
}
