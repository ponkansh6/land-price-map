import { median } from "./median.ts";

/** Plan 05 §5: time adjustment (B) and price-level adjustment (C). */
export type GrowthTable = Map<
  number,
  { byMunicipality: Map<string, number>; byPrefecture: Map<string, number> }
>;

/** Continuing residential L01 points of one year: municipality code + YoY %. */
export function buildGrowthYear(rows: { code: string; rate: number }[]): {
  byMunicipality: Map<string, number>;
  byPrefecture: Map<string, number>;
} {
  const group = (key: (code: string) => string) => {
    const lists = new Map<string, number[]>();
    for (const r of rows) {
      if (!Number.isFinite(r.rate)) continue;
      const k = key(r.code);
      const list = lists.get(k) ?? [];
      list.push(r.rate);
      lists.set(k, list);
    }
    const out = new Map<string, number>();
    for (const [k, list] of lists) {
      if (list.length >= 10) out.set(k, median(list)!);
    }
    return out;
  };
  return {
    byMunicipality: group((c) => c),
    byPrefecture: group((c) => c.slice(0, 2)),
  };
}

/**
 * Compound factor from trade year y to baseYear using each year's median YoY
 * (municipality first, prefecture fallback). Any missing year makes the
 * whole factor 1 and is reported via `missing`.
 */
export function timeFactor(
  table: GrowthTable,
  code: string,
  tradeYear: number,
  baseYear = 2026,
): { factor: number; missing: boolean } {
  let factor = 1;
  for (let year = tradeYear + 1; year <= baseYear; year++) {
    const entry = table.get(year);
    const g = entry?.byMunicipality.get(code) ?? entry?.byPrefecture.get(code.slice(0, 2));
    if (g === undefined || !Number.isFinite(g)) return { factor: 1, missing: true };
    factor *= 1 + g / 100;
  }
  if (!Number.isFinite(factor) || factor <= 0) return { factor: 1, missing: true };
  return { factor, missing: false };
}

export function adjustPrice(unitPrice: number, factor: number): number {
  return Math.round(unitPrice * factor);
}

/** Prefecture level factors from training stations; <10 stations -> 1. */
export function levelFactors(
  stations: { prefecture: string; publicMedian: number; tradeMedianB: number }[],
): Map<string, number> {
  const lists = new Map<string, number[]>();
  for (const s of stations) {
    if (!(s.publicMedian > 0) || !(s.tradeMedianB > 0)) continue;
    const list = lists.get(s.prefecture) ?? [];
    list.push(s.publicMedian / s.tradeMedianB);
    lists.set(s.prefecture, list);
  }
  const out = new Map<string, number>();
  for (const [pref, list] of lists) {
    if (list.length >= 10) {
      const m = median(list)!;
      if (Number.isFinite(m) && m > 0) out.set(pref, m);
    }
  }
  return out;
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

export type AdjustmentEvaluation = {
  stations: number;
  cases: number;
  medianError: number | null;
  p90Error: number | null;
  missingFactors: number;
};

/**
 * Plan 05 §5.5 adoption rule: start from A (raw); adopt B, then C, only when
 * evaluated on >=30 stations, median error improves by >=1 percentage point
 * and p90 does not worsen.
 */
export function chooseAdjustment(
  a: AdjustmentEvaluation,
  b: AdjustmentEvaluation,
  c: AdjustmentEvaluation,
): "raw" | "time" | "time-level" {
  const improves = (next: AdjustmentEvaluation, current: AdjustmentEvaluation) =>
    next.stations >= 30 &&
    next.medianError !== null &&
    current.medianError !== null &&
    next.p90Error !== null &&
    current.p90Error !== null &&
    current.medianError - next.medianError >= 0.01 &&
    next.p90Error <= current.p90Error;
  let chosen: "raw" | "time" | "time-level" = "raw";
  let current = a;
  if (improves(b, current)) {
    chosen = "time";
    current = b;
  }
  if (improves(c, current)) chosen = "time-level";
  return chosen;
}
