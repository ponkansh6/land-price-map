import distance from "@turf/distance";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import polygonClipping from "polygon-clipping";
import { median, type LandPoint } from "./data.ts";
import type { RankedStation } from "./jr-ranking.ts";
import { cutMunicipalities, snapMultiPolygon, type Municipality } from "./municipalities.ts";
import { outsideAreaId, stationAreaId, wideAreaId, type Assignment, type Stats } from "./schema.ts";

export const WALK_RADIUS_METERS = 1200;
export const WIDE_RADIUS_METERS = 4800;

export type StationAreaProperties = Stats & {
  kind: "station";
  areaId: string;
  stationId: string;
  stationName: string;
  rank: number;
  passengersPerDay: number;
  passengerYear: 2024;
  centerLon: number;
  centerLat: number;
};
export type WideAreaProperties = Stats & {
  kind: "wide";
  areaId: string;
  stationId: string;
  stationName: string;
  rank: number;
  passengersPerDay: number;
  passengerYear: 2024;
  centerLon: number;
  centerLat: number;
};
export type OutsideAreaProperties = Stats & {
  kind: "outside";
  areaId: string;
  code: string;
  name: string;
};
export type AreaProperties = StationAreaProperties | WideAreaProperties | OutsideAreaProperties;
export type StationAreaFeature = Feature<Polygon, StationAreaProperties>;
export type WideAreaFeature = Feature<Polygon | MultiPolygon, WideAreaProperties>;
export type OutsideAreaFeature = Feature<Polygon | MultiPolygon, OutsideAreaProperties>;
export type AreaFeature = StationAreaFeature | WideAreaFeature | OutsideAreaFeature;
export type AssignedPoint = LandPoint & {
  kind: "station" | "wide" | "outside";
  areaId: string;
  stationId?: string;
  stationName?: string;
};

export function classifyDistance(
  d: number | null,
  wideEligible = false,
): "inside" | "wide" | "outside" {
  if (d === null) return "outside";
  if (d <= WALK_RADIUS_METERS) return "inside";
  if (wideEligible && d <= WIDE_RADIUS_METERS) return "wide";
  return "outside";
}

export function nearestStation(
  coordinates: [number, number],
  stations: { stationId: string; stationName: string; coordinates: [number, number] }[],
): { stationId: string; stationName: string; coordinates: [number, number] } | null {
  let best: {
    station: { stationId: string; stationName: string; coordinates: [number, number] };
    meters: number;
  } | null = null;
  for (const station of stations) {
    const meters = distance(coordinates, station.coordinates, { units: "meters" });
    if (meters > WALK_RADIUS_METERS) continue;
    if (
      !best ||
      meters < best.meters ||
      (meters === best.meters && station.stationId.localeCompare(best.station.stationId) < 0)
    ) {
      best = { station, meters };
    }
  }
  return best?.station ?? null;
}

function summarize(points: LandPoint[]): Stats {
  const m = median(points.map((p) => p.price));
  return {
    median: m,
    count: points.length,
    l01Count: points.filter((p) => p.source === "L01").length,
    l02Count: points.filter((p) => p.source === "L02").length,
    displayCount: points.length,
    displayMedian: m,
    tradeCount: 0,
    tradeWindowQuarters: 0,
    tradeEnd: "",
    tradeAdjustment: "none",
  };
}

type Ring = [number, number][];

function project(lon: number, lat: number, lon0: number, lat0: number): [number, number] {
  return [(lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 110574];
}
function unproject(x: number, y: number, lon0: number, lat0: number): [number, number] {
  return [lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)), lat0 + y / 110574];
}

function clipHalfPlane(
  poly: [number, number][],
  nx: number,
  ny: number,
  c: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const fa = nx * a[0] + ny * a[1] - c;
    const fb = nx * b[0] + ny * b[1] - c;
    if (fa <= 1e-7) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  const cleaned: [number, number][] = [];
  for (const p of out) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.001) cleaned.push(p);
  }
  return cleaned;
}

function pointInRing(point: [number, number], ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

function closeRing(ring: [number, number][]): Ring {
  if (ring.length === 0) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function stationPolygon(
  station: RankedStation,
  competitors: RankedStation[],
  radius = WALK_RADIUS_METERS,
  sides = 24,
  requireCenter = true,
): Polygon {
  const [lon0, lat0] = station.coordinates;
  const center = project(lon0, lat0, lon0, lat0);
  let cell: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i * Math.PI * 2) / sides;
    cell.push([center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)]);
  }
  for (const other of competitors) {
    if (other.stationId === station.stationId) continue;
    const rough = distance(station.coordinates, other.coordinates, { units: "meters" });
    if (rough > radius * 2.5) continue;
    const q = project(other.coordinates[0], other.coordinates[1], lon0, lat0);
    const dx = q[0] - center[0];
    const dy = q[1] - center[1];
    if (dx === 0 && dy === 0) continue;
    const c = (q[0] * q[0] + q[1] * q[1] - center[0] * center[0] - center[1] * center[1]) / 2;
    cell = clipHalfPlane(cell, dx, dy, c);
    if (cell.length < 3) break;
  }
  const ring = closeRing(cell);
  if (ring.length < 4) throw new Error(`駅圏ポリゴンが不正です: ${station.stationId}`);
  if (requireCenter && !pointInRing(center, ring))
    throw new Error(`駅中心が駅圏ポリゴン外です: ${station.stationId}`);
  if (ringArea(ring) <= 0) throw new Error(`駅圏ポリゴンの面積が0です: ${station.stationId}`);
  const outRing = ring.map(([x, y]) => unproject(x, y, lon0, lat0)) as Ring;
  for (const [lon, lat] of outRing) {
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      lon < 122 ||
      lon > 154 ||
      lat < 20 ||
      lat > 46
    ) {
      throw new Error(`駅圏ポリゴン座標が範囲外です: ${station.stationId}`);
    }
  }
  return { type: "Polygon", coordinates: [outRing] };
}

type BBox = [number, number, number, number];
function bboxOf(geometry: Polygon | MultiPolygon): BBox {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polys)
    for (const ring of poly)
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
  return [minX, minY, maxX, maxY];
}
function bboxIntersects(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

/**
 * Wide-zone display geometry: 16-gon of radius 4,800m split by bisectors
 * against other wide-eligible stations only, then every inner station zone
 * (including excluded stations' and its own) cut out. Null when fully covered.
 */
function widePolygon(
  station: RankedStation,
  wideStations: RankedStation[],
  innerAreas: StationAreaFeature[],
): Polygon | MultiPolygon | null {
  const candidate = stationPolygon(station, wideStations, WIDE_RADIUS_METERS, 16);
  const bbox = bboxOf(candidate);
  const cutters = innerAreas.filter((f) => bboxIntersects(bbox, bboxOf(f.geometry)));
  if (cutters.length === 0) return candidate;
  // Display geometry only: snap to a ~1cm grid (coarser on retry, as in
  // cutMunicipalities) to avoid polygon-clipping sweep-line failures
  // from near-identical vertices between candidate and cutters.
  const cutAll = (factor: number): MultiPolygon["coordinates"] => {
    let result = snapMultiPolygon([candidate.coordinates], factor);
    for (const f of cutters) {
      if (result.length === 0) break;
      result = snapMultiPolygon(
        polygonClipping.difference(
          result as never,
          snapMultiPolygon([f.geometry.coordinates], factor) as never,
        ) as MultiPolygon["coordinates"],
        factor,
      );
    }
    return result;
  };
  let result: MultiPolygon["coordinates"] = [];
  let lastError: unknown;
  for (const factor of [1e7, 1e6, 1e5]) {
    try {
      result = cutAll(factor);
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError)
    throw new Error(
      `広域駅圏の切り抜きに失敗しました: ${station.stationId} (${station.stationName}) ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  if (!result || result.length === 0) return null;
  if (result.length === 1) return { type: "Polygon", coordinates: result[0] };
  return { type: "MultiPolygon", coordinates: result };
}

export function buildZones(
  rankedStations: RankedStation[],
  municipalities: Municipality[],
  points: LandPoint[],
  wideEligible: ReadonlySet<string> = new Set(),
): {
  areas: AreaFeature[];
  points: AssignedPoint[];
  assignments: Map<string, Assignment>;
  stationCount: number;
  wideCount: number;
  outsideCount: number;
  omittedWide: string[];
  omittedOutside: string[];
  distanceCalculations: number;
} {
  for (let i = 0; i < rankedStations.length; i++) {
    for (let j = i + 1; j < rankedStations.length; j++) {
      const a = rankedStations[i];
      const b = rankedStations[j];
      if (a.coordinates[0] === b.coordinates[0] && a.coordinates[1] === b.coordinates[1]) {
        throw new Error(
          `駅座標が完全一致しています: ${a.stationId} (${a.stationName}) / ${b.stationId} (${b.stationName})`,
        );
      }
    }
  }
  const wideStations = rankedStations.filter((st) => wideEligible.has(st.stationId));
  // 0.1-degree grid: at Japanese latitudes a cell is >= ~7.7km wide in
  // longitude and ~11km in latitude, so the 3x3 neighborhood always covers
  // the 4,800m wide radius.
  const grid = new Map<string, RankedStation[]>();
  const cellKey = (lon: number, lat: number) => `${Math.floor(lon * 10)},${Math.floor(lat * 10)}`;
  for (const station of rankedStations) {
    const key = cellKey(station.coordinates[0], station.coordinates[1]);
    const list = grid.get(key) ?? [];
    list.push(station);
    grid.set(key, list);
  }
  const nearbyStations = (coordinates: [number, number]): RankedStation[] => {
    const cx = Math.floor(coordinates[0] * 10);
    const cy = Math.floor(coordinates[1] * 10);
    const out: RankedStation[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) out.push(...(grid.get(`${cx + dx},${cy + dy}`) ?? []));
    return out;
  };
  const muniCodes = new Set(municipalities.map((m) => m.code));
  const grouped = new Map<string, LandPoint[]>();
  for (const st of rankedStations) grouped.set(stationAreaId(st.stationId), []);
  for (const st of wideStations) grouped.set(wideAreaId(st.stationId), []);
  for (const m of municipalities) grouped.set(outsideAreaId(m.code), []);
  const assignments = new Map<string, Assignment>();
  const assigned: AssignedPoint[] = [];
  let stationCount = 0;
  let wideCount = 0;
  let outsideCount = 0;
  let distanceCalculations = 0;
  for (const point of points) {
    if (assignments.has(point.id)) throw new Error(`地点IDが重複しています: ${point.id}`);
    type Best = { station: RankedStation; meters: number };
    let bestInner: Best | null = null as Best | null;
    let bestWide: Best | null = null as Best | null;
    for (const station of nearbyStations(point.coordinates)) {
      const meters = distance(point.coordinates, station.coordinates, { units: "meters" });
      distanceCalculations++;
      const cls = classifyDistance(meters, wideEligible.has(station.stationId));
      if (cls === "outside") continue;
      const current: Best | null = cls === "inside" ? bestInner : bestWide;
      if (
        !current ||
        meters < current.meters ||
        (meters === current.meters &&
          station.stationId.localeCompare(current.station.stationId) < 0)
      ) {
        if (cls === "inside") bestInner = { station, meters };
        else bestWide = { station, meters };
      }
    }
    let assignment: Assignment;
    if (bestInner) {
      assignment = {
        kind: "station",
        areaId: stationAreaId(bestInner.station.stationId),
        stationId: bestInner.station.stationId,
        stationName: bestInner.station.stationName,
      };
      stationCount++;
    } else if (bestWide) {
      assignment = {
        kind: "wide",
        areaId: wideAreaId(bestWide.station.stationId),
        stationId: bestWide.station.stationId,
        stationName: bestWide.station.stationName,
      };
      wideCount++;
    } else {
      if (!muniCodes.has(point.code)) {
        throw new Error(`市区町村に結合できません: ${point.id} code=${point.code}`);
      }
      assignment = { kind: "outside", areaId: outsideAreaId(point.code), code: point.code };
      outsideCount++;
    }
    assignments.set(point.id, assignment);
    grouped.get(assignment.areaId)!.push(point);
    assigned.push({
      ...point,
      kind: assignment.kind,
      areaId: assignment.areaId,
      ...(assignment.kind !== "outside"
        ? { stationId: assignment.stationId, stationName: assignment.stationName }
        : {}),
    });
  }
  assigned.sort((a, b) => a.areaId.localeCompare(b.areaId, "en") || a.id.localeCompare(b.id, "en"));
  const stationAreas: StationAreaFeature[] = rankedStations.map((station) => ({
    type: "Feature",
    geometry: stationPolygon(station, rankedStations),
    properties: {
      kind: "station",
      areaId: stationAreaId(station.stationId),
      stationId: station.stationId,
      stationName: station.stationName,
      rank: station.rank,
      passengersPerDay: station.passengersPerDay,
      passengerYear: 2024,
      centerLon: station.coordinates[0],
      centerLat: station.coordinates[1],
      ...summarize(grouped.get(stationAreaId(station.stationId)) ?? []),
    },
  }));
  const wideAreas: WideAreaFeature[] = [];
  const omittedWide: string[] = [];
  for (const station of wideStations) {
    const geometry = widePolygon(station, wideStations, stationAreas);
    const stats = summarize(grouped.get(wideAreaId(station.stationId)) ?? []);
    if (!geometry) {
      if (stats.count > 0)
        throw new Error(
          `広域駅圏の面が消失しましたが地点が残っています: ${station.stationId} (${station.stationName}) count=${stats.count}`,
        );
      omittedWide.push(station.stationId);
      continue;
    }
    wideAreas.push({
      type: "Feature",
      geometry,
      properties: {
        kind: "wide",
        areaId: wideAreaId(station.stationId),
        stationId: station.stationId,
        stationName: station.stationName,
        rank: station.rank,
        passengersPerDay: station.passengersPerDay,
        passengerYear: 2024,
        centerLon: station.coordinates[0],
        centerLat: station.coordinates[1],
        ...stats,
      },
    });
  }
  const cut = cutMunicipalities(
    municipalities,
    [...stationAreas, ...wideAreas].map((f) => ({
      areaId: f.properties.areaId,
      geometry: f.geometry,
    })),
    new Set(
      municipalities
        .filter((m) => (grouped.get(outsideAreaId(m.code)) ?? []).length === 0)
        .map((m) => m.code),
    ),
  );
  const outsideAreas: OutsideAreaFeature[] = cut.kept.map((muni) => ({
    type: "Feature",
    geometry: muni.geometry,
    properties: {
      kind: "outside",
      areaId: outsideAreaId(muni.code),
      code: muni.code,
      name: muni.name,
      ...summarize(grouped.get(outsideAreaId(muni.code)) ?? []),
    },
  }));
  return {
    areas: [...stationAreas, ...wideAreas, ...outsideAreas],
    points: assigned,
    assignments,
    stationCount,
    wideCount,
    outsideCount,
    omittedWide,
    omittedOutside: cut.omitted,
    distanceCalculations,
  };
}
