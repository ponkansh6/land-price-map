import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { median } from "../src/lib/land-price/median.ts";
import type { Municipality } from "../src/lib/land-price/municipalities.ts";
import type { RankedStation } from "../src/lib/land-price/jr-ranking.ts";
import type { AreaFeature, AssignedPoint } from "../src/lib/land-price/jr-zones.ts";
import { parseTradesCsv, type Trade } from "../src/lib/land-price/trades.ts";
import {
  assignTrades,
  buildAddressIndex,
  parseIsjCsv,
  type AssignedTrade,
} from "../src/lib/land-price/trade-location.ts";
import {
  adjustPrice,
  buildGrowthYear,
  chooseAdjustment,
  levelFactors,
  percentile,
  timeFactor,
  type AdjustmentEvaluation,
  type GrowthTable,
} from "../src/lib/land-price/trade-prices.ts";
import {
  periodIndex,
  supplementStation,
  type SupplementResult,
  type TradeAdjustment,
} from "../src/lib/land-price/station-supplement.ts";

export const TRADE_END_PERIOD = periodIndex(2026, 2);
const decoder = new TextDecoder("shift_jis");

function unzipText(zipPath: string, pattern: string): string {
  const buf = execFileSync("unzip", ["-p", zipPath, pattern], { maxBuffer: 512 * 1024 * 1024 });
  return decoder.decode(buf);
}

export type TradeInputs = {
  trades: Trade[];
  totalRows: number;
  excluded: Record<string, number>;
  growth: GrowthTable;
  growthMissingYears: number[];
};

export async function loadTradeInputs(root: string): Promise<TradeInputs> {
  const dataDir = path.join(root, ".data");
  const manifest = JSON.parse(
    await readFile(path.join(dataDir, "trades", "manifest.json"), "utf8"),
  ) as { files: { prefecture: string; bytes: number; sha256: string }[] };
  if (manifest.files.length !== 47) throw new Error("取引マニフェストが47都道府県分ありません");
  const trades: Trade[] = [];
  const seen = new Set<string>();
  const excluded: Record<string, number> = {};
  let totalRows = 0;
  for (const file of manifest.files) {
    const zipPath = path.join(dataDir, "trades", `${file.prefecture}.zip`);
    const buf = await readFile(zipPath);
    const sha = createHash("sha256").update(buf).digest("hex");
    if (sha !== file.sha256 || buf.byteLength !== file.bytes) {
      throw new Error(`取引原本のハッシュ不一致: ${file.prefecture}`);
    }
    const parsed = parseTradesCsv(unzipText(zipPath, "*.csv"));
    totalRows += parsed.total;
    for (const [reason, n] of Object.entries(parsed.excluded)) {
      excluded[reason] = (excluded[reason] ?? 0) + n;
    }
    for (const trade of parsed.trades) {
      if (seen.has(trade.hash)) {
        excluded["完全一致の重複"] = (excluded["完全一致の重複"] ?? 0) + 1;
        continue;
      }
      seen.add(trade.hash);
      trades.push(trade);
    }
  }
  const growth: GrowthTable = new Map();
  const growthMissingYears: number[] = [];
  for (let year = 2022; year <= 2026; year++) {
    const yy = String(year).slice(2);
    const zipPath = path.join(dataDir, `L01-${yy}_GML.zip`);
    let raw: string;
    try {
      raw = execFileSync("unzip", ["-p", zipPath, `*L01-${yy}.geojson`], {
        maxBuffer: 512 * 1024 * 1024,
      }).toString("utf8");
    } catch {
      growthMissingYears.push(year);
      continue;
    }
    const geojson = JSON.parse(raw) as {
      features: { properties: Record<string, unknown> }[];
    };
    const rows: { code: string; rate: number }[] = [];
    for (const f of geojson.features) {
      const p = f.properties;
      // Residential, continuing points only (L01_010 === 1), YoY % in L01_009.
      if (p.L01_002 !== "000" || p.L01_010 !== 1) continue;
      if (typeof p.L01_001 !== "string" || typeof p.L01_009 !== "number") continue;
      if (p.L01_007 !== year) continue;
      rows.push({ code: p.L01_001, rate: p.L01_009 });
    }
    growth.set(year, buildGrowthYear(rows));
  }
  return { trades, totalRows, excluded, growth, growthMissingYears };
}

export async function loadAddressIndex(root: string) {
  const points = [];
  for (let p = 1; p <= 47; p++) {
    const code = `${String(p).padStart(2, "0")}000`;
    const zipPath = path.join(root, ".data", "isj", `${code}-18.0b.zip`);
    points.push(...parseIsjCsv(unzipText(zipPath, "*.csv")));
  }
  return buildAddressIndex(points);
}

function pointInRing(point: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function stationPrefectures(
  stations: RankedStation[],
  municipalities: Municipality[],
): Map<string, string> {
  const boxes = municipalities.map((m) => {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    const polys = m.geometry.type === "Polygon" ? [m.geometry.coordinates] : m.geometry.coordinates;
    for (const poly of polys)
      for (const ring of poly)
        for (const [x, y] of ring) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    return { m, minX, minY, maxX, maxY };
  });
  const out = new Map<string, string>();
  for (const station of stations) {
    const [lon, lat] = station.coordinates;
    for (const b of boxes) {
      if (lon < b.minX || lon > b.maxX || lat < b.minY || lat > b.maxY) continue;
      const polys =
        b.m.geometry.type === "Polygon" ? [b.m.geometry.coordinates] : b.m.geometry.coordinates;
      const hit = polys.some(
        (poly) =>
          pointInRing([lon, lat], poly[0] as [number, number][]) &&
          !poly.slice(1).some((hole) => pointInRing([lon, lat], hole as [number, number][])),
      );
      if (hit) {
        out.set(station.stationId, b.m.code.slice(0, 2));
        break;
      }
    }
  }
  return out;
}

export type StationTradeData = {
  station: RankedStation;
  publicPrices: number[];
  publicIds: string[];
  trades: AssignedTrade[];
};

export function groupByStation(
  stations: RankedStation[],
  points: AssignedPoint[],
  assigned: AssignedTrade[],
): Map<string, StationTradeData> {
  const map = new Map<string, StationTradeData>(
    stations.map((station) => [
      station.stationId,
      { station, publicPrices: [], publicIds: [], trades: [] },
    ]),
  );
  for (const p of points) {
    if (p.kind !== "station" || !p.stationId) continue;
    const entry = map.get(p.stationId)!;
    entry.publicPrices.push(p.price);
    entry.publicIds.push(p.id);
  }
  for (const t of assigned) map.get(t.stationId)?.trades.push(t);
  return map;
}

type PricedTrade = AssignedTrade & { priceA: number; priceB: number; factorMissing: boolean };

function priceTrades(trades: AssignedTrade[], growth: GrowthTable): PricedTrade[] {
  return trades.map((t) => {
    const { factor, missing } = timeFactor(growth, t.code, t.year);
    return {
      ...t,
      priceA: t.unitPrice,
      priceB: adjustPrice(t.unitPrice, factor),
      factorMissing: missing,
    };
  });
}

const inWindow = (t: { period: number }, quarters: number) =>
  t.period <= TRADE_END_PERIOD && t.period > TRADE_END_PERIOD - quarters;

/** Plan 05 §5.4 cross-validation for one window (12 or 20 quarters). */
export function evaluateWindow(
  grouped: Map<string, StationTradeData>,
  growth: GrowthTable,
  prefectures: Map<string, string>,
  quarters: 12 | 20,
): {
  a: AdjustmentEvaluation;
  b: AdjustmentEvaluation;
  c: AdjustmentEvaluation;
  chosen: TradeAdjustment;
} {
  const eligible: { data: StationTradeData; trades: PricedTrade[]; publicMedian: number }[] = [];
  for (const data of grouped.values()) {
    if (data.publicPrices.length < 5) continue;
    const trades = priceTrades(
      data.trades.filter((t) => inWindow(t, quarters)),
      growth,
    );
    if (trades.length < 3) continue;
    eligible.push({ data, trades, publicMedian: median(data.publicPrices)! });
  }
  const errors: Record<"a" | "b" | "c", number[]> = { a: [], b: [], c: [] };
  let missingFactors = 0;
  for (let fold = 0; fold < 5; fold++) {
    const train = eligible.filter((e) => Number(e.data.station.stationId) % 5 !== fold);
    const test = eligible.filter((e) => Number(e.data.station.stationId) % 5 === fold);
    const factors = levelFactors(
      train.map((e) => ({
        prefecture: prefectures.get(e.data.station.stationId) ?? "",
        publicMedian: e.publicMedian,
        tradeMedianB: median(e.trades.map((t) => t.priceB))!,
      })),
    );
    for (const e of test) {
      const pref = prefectures.get(e.data.station.stationId) ?? "";
      const level = factors.get(pref);
      if (level === undefined) missingFactors++;
      const sortedIds = e.data.publicIds
        .map((id, i) => ({ id, price: e.data.publicPrices[i] }))
        .sort((x, y) => x.id.localeCompare(y.id, "en"));
      const prices: Record<"a" | "b" | "c", number[]> = {
        a: e.trades.map((t) => t.priceA),
        b: e.trades.map((t) => t.priceB),
        c: e.trades.map((t) => adjustPrice(t.priceB, level ?? 1)),
      };
      for (const keep of [0, 1, 2]) {
        const kept = sortedIds.slice(0, keep).map((x) => x.price);
        const reference = median(sortedIds.slice(keep).map((x) => x.price))!;
        for (const key of ["a", "b", "c"] as const) {
          const candidate = median([...kept, ...prices[key]])!;
          errors[key].push(Math.abs(candidate - reference) / reference);
        }
      }
    }
  }
  const summarize = (list: number[]): AdjustmentEvaluation => ({
    stations: eligible.length,
    cases: list.length,
    medianError: median(list),
    p90Error: percentile(list, 90),
    missingFactors,
  });
  const a = summarize(errors.a);
  const b = summarize(errors.b);
  const c = summarize(errors.c);
  return { a, b, c, chosen: chooseAdjustment(a, b, c) };
}

export type SupplementOutcome = {
  byStation: Map<string, SupplementResult>;
  adjustment12: TradeAdjustment;
  adjustment20: TradeAdjustment;
  evaluation12: ReturnType<typeof evaluateWindow>;
  evaluation20: ReturnType<typeof evaluateWindow>;
  levelFactor12: Map<string, number>;
  levelFactor20: Map<string, number>;
  assignedCount: number;
  unassignedByPrefecture: Record<string, number>;
  outsideZone: number;
  factorMissingAdopted: number;
};

export async function runSupplement(args: {
  root: string;
  stations: RankedStation[];
  municipalities: Municipality[];
  points: AssignedPoint[];
  inputs: TradeInputs;
}): Promise<SupplementOutcome> {
  const index = await loadAddressIndex(args.root);
  const { assigned, unassignedByPrefecture, outsideZone } = assignTrades(
    args.inputs.trades,
    index,
    args.stations,
  );
  const grouped = groupByStation(args.stations, args.points, assigned);
  const prefectures = stationPrefectures(args.stations, args.municipalities);
  const evaluation12 = evaluateWindow(grouped, args.inputs.growth, prefectures, 12);
  const evaluation20 = evaluateWindow(grouped, args.inputs.growth, prefectures, 20);
  const allLevelFactors = (quarters: 12 | 20) => {
    const training: { prefecture: string; publicMedian: number; tradeMedianB: number }[] = [];
    for (const data of grouped.values()) {
      if (data.publicPrices.length < 5) continue;
      const trades = priceTrades(
        data.trades.filter((t) => inWindow(t, quarters)),
        args.inputs.growth,
      );
      if (trades.length < 3) continue;
      training.push({
        prefecture: prefectures.get(data.station.stationId) ?? "",
        publicMedian: median(data.publicPrices)!,
        tradeMedianB: median(trades.map((t) => t.priceB))!,
      });
    }
    return levelFactors(training);
  };
  const levelFactor12 = allLevelFactors(12);
  const levelFactor20 = allLevelFactors(20);
  const byStation = new Map<string, SupplementResult>();
  let factorMissingAdopted = 0;
  for (const data of grouped.values()) {
    const priced = priceTrades(data.trades, args.inputs.growth);
    const pricedByHash = new Map(priced.map((t) => [t.hash, t]));
    const result = supplementStation({
      publicPrices: data.publicPrices,
      trades: priced.map((t) => ({
        hash: t.hash,
        period: t.period,
        price: t.priceA,
        townKey: t.townKey,
      })),
      endPeriod: TRADE_END_PERIOD,
      adjustment12: evaluation12.chosen,
      adjustment20: evaluation20.chosen,
      priceFor: (trade, quarters) => {
        const p = pricedByHash.get(trade.hash)!;
        const chosen = quarters === 12 ? evaluation12.chosen : evaluation20.chosen;
        if (chosen === "raw") return p.priceA;
        if (chosen === "time") return p.priceB;
        const factors = quarters === 12 ? levelFactor12 : levelFactor20;
        const level = factors.get(prefectures.get(data.station.stationId) ?? "") ?? 1;
        return adjustPrice(p.priceB, level);
      },
    });
    for (const adopted of result.adopted) {
      if (pricedByHash.get(adopted.hash)?.factorMissing) factorMissingAdopted++;
    }
    byStation.set(data.station.stationId, result);
  }
  return {
    byStation,
    adjustment12: evaluation12.chosen,
    adjustment20: evaluation20.chosen,
    evaluation12,
    evaluation20,
    levelFactor12,
    levelFactor20,
    assignedCount: assigned.length,
    unassignedByPrefecture,
    outsideZone,
    factorMissingAdopted,
  };
}

/** Apply supplement results onto area features; returns audit rows. */
export function applySupplement(areas: AreaFeature[], outcome: SupplementOutcome): void {
  const adoptedHashes = new Set<string>();
  for (const area of areas) {
    if (area.properties.kind !== "station") continue;
    const result = outcome.byStation.get(area.properties.stationId);
    if (!result) throw new Error(`補完結果がありません: ${area.properties.stationId}`);
    for (const adopted of result.adopted) {
      if (adoptedHashes.has(adopted.hash)) throw new Error(`採用取引が駅間で重複: ${adopted.hash}`);
      adoptedHashes.add(adopted.hash);
    }
    area.properties.displayCount = result.displayCount;
    area.properties.displayMedian = result.displayMedian;
    area.properties.tradeCount = result.tradeCount;
    area.properties.tradeWindowQuarters = result.tradeWindowQuarters;
    area.properties.tradeEnd = result.tradeEnd;
    area.properties.tradeAdjustment = result.tradeAdjustment;
  }
}
