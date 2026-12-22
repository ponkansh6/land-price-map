import distance from "@turf/distance";
import type { FeatureCollection, Point } from "geojson";

import { SCHEMA_VERSION, type Assignment } from "./schema.ts";

export { SCHEMA_VERSION };

export type LandSource = "L01" | "L02";
export type ValuationDate = "2026-01-01" | "2026-07-01";

export type LandPoint = {
  id: string;
  code: string;
  address: string;
  price: number;
  coordinates: [number, number];
  source: LandSource;
  valuationDate: ValuationDate;
  commonFlag?: 0 | 1;
};

export type PointProperties = {
  id: string;
  code: string;
  address: string;
  price: number;
  source: LandSource;
  valuationDate: ValuationDate;
  kind: "station" | "outside";
  areaId: string;
  stationId?: string;
  stationName?: string;
};

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
function pushReason(reasons: Map<string, number>, reason: string): void {
  reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
}
function formatReasons(reasons: Map<string, number>): string {
  return [...reasons.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "ja"))
    .map(([reason, count]) => `${reason} ${count}件`)
    .join("、");
}
function throwReasons(reasons: Map<string, number>, label: string): void {
  if (reasons.size === 0) return;
  const total = [...reasons.values()].reduce((a, b) => a + b, 0);
  throw new Error(`不正な${label} ${total}件: ${formatReasons(reasons)}`);
}

function parseCoordinates(
  geometry: unknown,
  reasons: Map<string, number>,
): [number, number] | null {
  if (!isRecord(geometry) || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) {
    pushReason(reasons, "不正座標");
    return null;
  }
  const [lon, lat] = geometry.coordinates;
  if (
    !isFiniteNumber(lon) ||
    !isFiniteNumber(lat) ||
    lon < 122 ||
    lon > 154 ||
    lat < 20 ||
    lat > 46
  ) {
    pushReason(reasons, "不正座標");
    return null;
  }
  return [lon, lat];
}

function validateCommonFields(args: {
  code: unknown;
  serial: unknown;
  year: unknown;
  price: unknown;
  address: unknown;
  reasons: Map<string, number>;
}): { code: string; serial: string; address: string; price: number } | null {
  const { code, serial, year, price, address, reasons } = args;
  let invalid = false;
  if (typeof code !== "string" || !/^\d{5}$/.test(code)) {
    pushReason(reasons, "コード欠落");
    invalid = true;
  }
  if (!isNonEmptyString(serial)) {
    pushReason(reasons, "連番欠落");
    invalid = true;
  }
  if (year !== 2026) {
    pushReason(reasons, "不正年");
    invalid = true;
  }
  if (!isFiniteNumber(price) || !Number.isInteger(price) || price <= 0) {
    if (isFiniteNumber(price) && !Number.isInteger(price)) pushReason(reasons, "小数価格");
    else if (isFiniteNumber(price) && price < 0) pushReason(reasons, "負価格");
    else if (isFiniteNumber(price) && price === 0) pushReason(reasons, "非正価格");
    else pushReason(reasons, "価格不正");
    invalid = true;
  } else {
    // ok
  }
  if (!isNonEmptyString(address)) {
    pushReason(reasons, "住所欠落");
    invalid = true;
  }
  if (invalid) return null;
  return {
    code: code as string,
    serial: (serial as string).trim(),
    address: (address as string).trim(),
    price: price as number,
  };
}

export function extractResidentialPoints(input: unknown): LandPoint[] {
  if (!isRecord(input) || input.type !== "FeatureCollection" || !Array.isArray(input.features)) {
    throw new Error("不正な住宅地データ 1件: FeatureCollectionではない 1件");
  }
  const reasons = new Map<string, number>();
  const seenIds = new Set<string>();
  const points: LandPoint[] = [];

  for (const feature of input.features) {
    if (!isRecord(feature)) {
      pushReason(reasons, "feature不正");
      continue;
    }
    const properties = isRecord(feature.properties) ? feature.properties : null;
    const kind = properties?.L01_002;
    if (kind !== "000") continue;
    const coords = parseCoordinates(feature.geometry, reasons);
    const common = validateCommonFields({
      code: properties?.L01_001,
      serial: properties?.L01_003,
      year: properties?.L01_007,
      price: properties?.L01_008,
      address: properties?.L01_025,
      reasons,
    });
    if (!coords || !common) continue;
    const id = `L01:${common.code}-${kind}-${common.serial}`;
    if (seenIds.has(id)) {
      pushReason(reasons, "重複ID");
      continue;
    }
    seenIds.add(id);
    points.push({
      id,
      code: common.code,
      address: common.address,
      price: common.price,
      coordinates: coords,
      source: "L01",
      valuationDate: "2026-01-01",
    });
  }
  throwReasons(reasons, "住宅地データ");
  points.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return points;
}

export function extractPrefecturalPoints(input: unknown): LandPoint[] {
  if (!isRecord(input) || input.type !== "FeatureCollection" || !Array.isArray(input.features)) {
    throw new Error("不正な都道府県地価調査データ 1件: FeatureCollectionではない 1件");
  }
  const reasons = new Map<string, number>();
  const seenIds = new Set<string>();
  const points: LandPoint[] = [];

  for (const feature of input.features) {
    if (!isRecord(feature)) {
      pushReason(reasons, "feature不正");
      continue;
    }
    const properties = isRecord(feature.properties) ? feature.properties : null;
    const kind = properties?.L02_001;
    if (kind !== "000") continue;
    const coords = parseCoordinates(feature.geometry, reasons);
    const common = validateCommonFields({
      code: properties?.L02_020,
      serial: properties?.L02_002,
      year: properties?.L02_005,
      price: properties?.L02_006,
      address: properties?.L02_022,
      reasons,
    });
    const flag = properties?.L02_054;
    if (flag !== 0 && flag !== 1) {
      pushReason(reasons, "フラグ欠落");
    }
    if (!coords || !common || (flag !== 0 && flag !== 1)) continue;
    const id = `L02:${common.code}-${kind}-${common.serial}`;
    if (seenIds.has(id)) {
      pushReason(reasons, "重複ID");
      continue;
    }
    seenIds.add(id);
    points.push({
      id,
      code: common.code,
      address: common.address,
      price: common.price,
      coordinates: coords,
      source: "L02",
      valuationDate: "2026-07-01",
      commonFlag: flag,
    });
  }
  throwReasons(reasons, "都道府県地価調査データ");
  points.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return points;
}

export type DedupeResult = {
  points: LandPoint[];
  removedCommon: number;
  removedSameAddress: { l01Id: string; l02Id: string; distanceMeters: number }[];
};

export function dedupePoints(l01: LandPoint[], l02: LandPoint[]): DedupeResult {
  const kept: LandPoint[] = [...l01];
  let removedCommon = 0;
  const removedSameAddress: { l01Id: string; l02Id: string; distanceMeters: number }[] = [];

  // index L01 by code+address for candidate lookup
  const byCodeAddress = new Map<string, LandPoint[]>();
  for (const p of l01) {
    const key = `${p.code}\0${p.address}`;
    const list = byCodeAddress.get(key);
    if (list) list.push(p);
    else byCodeAddress.set(key, [p]);
  }

  for (const p of l02) {
    if (p.commonFlag === 1) {
      removedCommon++;
      continue;
    }
    const key = `${p.code}\0${p.address}`;
    const candidates = (byCodeAddress.get(key) ?? []).map((l) => ({
      l01: l,
      distanceMeters: distance(p.coordinates, l.coordinates, { units: "meters" }),
    }));
    const near = candidates.filter((c) => c.distanceMeters <= 10);
    if (near.length === 0) {
      kept.push(p);
      continue;
    }
    if (near.length > 1) {
      throw new Error(
        `L02重複候補が複数あります: ${p.id} -> ${near.map((n) => n.l01.id).join(", ")}`,
      );
    }
    const match = near[0];
    // 10m超は not in near; near means <=10m. But spec says "同住所で10m超は要確認として公開前に停止"
    // so if same address exists but distance >10m we must stop.
    const sameAddressFar = candidates.filter((c) => c.distanceMeters > 10);
    if (sameAddressFar.length > 0 && near.length === 1) {
      // there is a near match and also far same-address matches - ambiguous
      throw new Error(`L02同住所候補が曖昧です: ${p.id}`);
    }
    removedSameAddress.push({
      l01Id: match.l01.id,
      l02Id: p.id,
      distanceMeters: match.distanceMeters,
    });
  }

  // Also detect same-address-but-over-10m with no near match: must stop
  for (const p of l02) {
    if (p.commonFlag === 1) continue;
    const key = `${p.code}\0${p.address}`;
    const candidates = (byCodeAddress.get(key) ?? []).map((l) => ({
      l01: l,
      distanceMeters: distance(p.coordinates, l.coordinates, { units: "meters" }),
    }));
    const near = candidates.filter((c) => c.distanceMeters <= 10);
    const far = candidates.filter((c) => c.distanceMeters > 10);
    if (near.length === 0 && far.length > 0) {
      throw new Error(
        `L02同住所で10m超の候補があります（要確認）: ${p.id} -> ${far.map((c) => `${c.l01.id}:${c.distanceMeters.toFixed(2)}m`).join(", ")}`,
      );
    }
  }

  // dedupe kept by id just in case
  const seen = new Set<string>();
  const unique: LandPoint[] = [];
  for (const p of kept) {
    if (seen.has(p.id)) throw new Error(`重複ID: ${p.id}`);
    seen.add(p.id);
    unique.push(p);
  }
  unique.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return { points: unique, removedCommon, removedSameAddress };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildPointsGeoJson(
  points: LandPoint[],
  assignments: Map<string, Assignment>,
): FeatureCollection<Point, PointProperties> & { schemaVersion: number } {
  return {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: points.map((point) => {
      const a = assignments.get(point.id);
      if (!a) throw new Error(`地点の所属がありません: ${point.id}`);
      return {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: point.coordinates },
        properties: {
          id: point.id,
          code: point.code,
          address: point.address,
          price: point.price,
          source: point.source,
          valuationDate: point.valuationDate,
          kind: a.kind,
          areaId: a.areaId,
          ...(a.kind === "station" ? { stationId: a.stationId, stationName: a.stationName } : {}),
        },
      };
    }),
  };
}
