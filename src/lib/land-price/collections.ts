import { median } from "./median.ts";
import type { Feature, Point } from "geojson";
import type { PointProperties } from "./data.ts";
import type { AreaFeature } from "./jr-zones.ts";
import { isRecord, validGeometry, validPosition } from "./geometry.ts";
import { outsideAreaId, SCHEMA_VERSION, stationAreaId, wideAreaId } from "./schema.ts";

export type PointFeature = Feature<Point, PointProperties>;
type Collection<T> = { type: "FeatureCollection"; schemaVersion: number; features: T[] };

function collection(value: unknown): value is Collection<unknown> {
  return (
    isRecord(value) &&
    value.type === "FeatureCollection" &&
    value.schemaVersion === SCHEMA_VERSION &&
    Array.isArray(value.features)
  );
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validAssignment(p: Record<string, unknown>): boolean {
  if (p.kind === "station") {
    return text(p.stationId) && text(p.stationName) && p.areaId === stationAreaId(p.stationId);
  }
  if (p.kind === "wide") {
    return text(p.stationId) && text(p.stationName) && p.areaId === wideAreaId(p.stationId);
  }
  return (
    p.kind === "outside" &&
    text(p.code) &&
    /^\d{5}$/.test(p.code) &&
    p.areaId === outsideAreaId(p.code)
  );
}

const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** Plan 05 §6.1 delivery contract for display stats. */
function validDisplayStats(p: Record<string, unknown>): boolean {
  if (!count(p.displayCount) || !count(p.tradeCount)) return false;
  if (p.tradeCount === 0) {
    return (
      p.displayCount === p.count &&
      p.displayMedian === p.median &&
      p.tradeWindowQuarters === 0 &&
      p.tradeEnd === "" &&
      p.tradeAdjustment === "none"
    );
  }
  return (
    p.kind === "station" &&
    typeof p.count === "number" &&
    p.count <= 2 &&
    p.displayCount === p.count + p.tradeCount &&
    p.displayCount >= 3 &&
    positive(p.displayMedian) &&
    (p.tradeWindowQuarters === 12 || p.tradeWindowQuarters === 20) &&
    typeof p.tradeEnd === "string" &&
    /^\d{4}Q[1-4]$/.test(p.tradeEnd) &&
    (p.tradeAdjustment === "raw" ||
      p.tradeAdjustment === "time" ||
      p.tradeAdjustment === "time-level")
  );
}

export function isAreasCollection(value: unknown): value is Collection<AreaFeature> {
  if (!collection(value) || !value.features.length) return false;
  const ids = new Set<string>();
  for (const f of value.features) {
    if (
      !isRecord(f) ||
      f.type !== "Feature" ||
      !validGeometry(f.geometry) ||
      !isRecord(f.properties)
    )
      return false;
    const p = f.properties;
    if (!validAssignment(p) || !text(p.areaId) || ids.has(p.areaId)) return false;
    ids.add(p.areaId);
    if (
      !count(p.count) ||
      !count(p.l01Count) ||
      !count(p.l02Count) ||
      p.l01Count + p.l02Count !== p.count
    )
      return false;
    if (
      p.count === 0
        ? p.median !== null
        : typeof p.median !== "number" || !Number.isFinite(p.median) || p.median <= 0
    )
      return false;
    if (!validDisplayStats(p)) return false;
    if (p.kind === "station" || p.kind === "wide") {
      if (
        (p.kind === "station" && f.geometry.type !== "Polygon") ||
        !count(p.rank) ||
        !p.rank ||
        !count(p.passengersPerDay) ||
        p.passengerYear !== 2024 ||
        !validPosition([p.centerLon, p.centerLat])
      )
        return false;
    } else if (!text(p.name)) return false;
  }
  // A wide area must belong to a delivered inner station area with the same
  // station facts; trades never supplement the wide band.
  const stations = new Map<string, Record<string, unknown>>();
  for (const f of value.features as { properties: Record<string, unknown> }[]) {
    if (f.properties.kind === "station")
      stations.set(f.properties.stationId as string, f.properties);
  }
  for (const f of value.features as { properties: Record<string, unknown> }[]) {
    const p = f.properties;
    if (p.kind !== "wide") continue;
    if (p.tradeCount !== 0) return false;
    const parent = stations.get(p.stationId as string);
    if (!parent) return false;
    if (
      parent.stationName !== p.stationName ||
      parent.rank !== p.rank ||
      parent.passengersPerDay !== p.passengersPerDay ||
      parent.centerLon !== p.centerLon ||
      parent.centerLat !== p.centerLat
    )
      return false;
  }
  return true;
}

// A partial or stale response must not appear as a valid list of cheaper or missing points.
export function isPointsCollection(
  value: unknown,
  areas: AreaFeature[],
): value is Collection<PointFeature> {
  if (!collection(value)) return false;
  const ids = new Set<string>();
  const remaining = new Map(
    areas.map(({ properties: p }) => [
      p.areaId,
      {
        L01: p.l01Count,
        L02: p.l02Count,
        expectedMedian: p.median,
        prices: [] as number[],
        kind: p.kind,
        stationId: p.kind === "outside" ? undefined : p.stationId,
        stationName: p.kind === "outside" ? undefined : p.stationName,
      },
    ]),
  );
  for (const f of value.features) {
    if (
      !isRecord(f) ||
      f.type !== "Feature" ||
      !isRecord(f.geometry) ||
      f.geometry.type !== "Point" ||
      !validPosition(f.geometry.coordinates) ||
      !isRecord(f.properties)
    )
      return false;
    const p = f.properties;
    if (
      !validAssignment(p) ||
      !text(p.areaId) ||
      !text(p.id) ||
      ids.has(p.id) ||
      !text(p.address) ||
      !text(p.code) ||
      !/^\d{5}$/.test(p.code) ||
      !count(p.price) ||
      !p.price
    )
      return false;
    if (p.source !== "L01" && p.source !== "L02") return false;
    if (p.valuationDate !== (p.source === "L01" ? "2026-01-01" : "2026-07-01")) return false;
    const area = remaining.get(p.areaId);
    if (!area || area.kind !== p.kind) return false;
    if (area.kind === "outside") {
      if (p.stationId !== undefined || p.stationName !== undefined) return false;
    } else if (p.stationId !== area.stationId || p.stationName !== area.stationName) return false;
    if (--area[p.source] < 0) return false;
    area.prices.push(p.price);
    ids.add(p.id);
  }
  for (const { L01, L02, prices, expectedMedian } of remaining.values()) {
    if (L01 || L02 || median(prices) !== expectedMedian) return false;
  }
  return true;
}
