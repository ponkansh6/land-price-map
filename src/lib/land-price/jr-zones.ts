import distance from "@turf/distance";
import type { Feature, Polygon } from "geojson";
import type { LandPoint } from "./data.ts";
import type { RankedStation } from "./jr-ranking.ts";

export const WALK_RADIUS_METERS = 1200;

export type ZoneProperties = {
  stationId: string;
  stationName: string;
  rank: number;
  passengersPerDay: number;
  passengerYear: 2024;
  centerLon: number;
  centerLat: number;
  median: number | null;
  count: number;
  l01Count: number;
  l02Count: number;
};

export type StationAreaFeature = Feature<Polygon, ZoneProperties>;

export function classifyDistance(d: number | null): "inside" | "outside" {
  return d !== null && d <= WALK_RADIUS_METERS ? "inside" : "outside";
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

export function buildStationZones(
  rankedStations: RankedStation[],
  points: LandPoint[],
): {
  areas: StationAreaFeature[];
  points: (LandPoint & { stationId: string; stationName: string })[];
  assignments: Map<string, { stationId: string; stationName: string }>;
  outsideCount: number;
} {
  // validate duplicate coordinates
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

  // assign points to nearest ranked station
  const assignments = new Map<string, { stationId: string; stationName: string }>();
  const grouped = new Map<string, LandPoint[]>();
  for (const s of rankedStations) grouped.set(s.stationId, []);
  let outsideCount = 0;
  const assignedPoints: (LandPoint & { stationId: string; stationName: string })[] = [];

  for (const point of points) {
    const station = nearestStation(point.coordinates, rankedStations);
    if (!station) {
      outsideCount++;
      continue;
    }
    const info = { stationId: station.stationId, stationName: station.stationName };
    assignments.set(point.id, info);
    grouped.get(station.stationId)!.push(point);
    assignedPoints.push({ ...point, ...info });
  }

  assignedPoints.sort(
    (a, b) => a.stationId.localeCompare(b.stationId, "en") || a.id.localeCompare(b.id, "en"),
  );

  // build polygons in rank order
  const areas: StationAreaFeature[] = rankedStations.map((station) => {
    const pts = grouped.get(station.stationId) ?? [];
    const prices = pts.map((p) => p.price).sort((a, b) => a - b);
    const med =
      prices.length === 0
        ? null
        : prices.length % 2 === 1
          ? prices[(prices.length / 2) | 0]
          : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;
    const l01Count = pts.filter((p) => p.source === "L01").length;
    const l02Count = pts.filter((p) => p.source === "L02").length;

    const [lon0, lat0] = station.coordinates;
    const center = project(lon0, lat0, lon0, lat0);
    // initial circle
    let cell: [number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI * 2) / 24;
      cell.push([
        center[0] + WALK_RADIUS_METERS * Math.cos(a),
        center[1] + WALK_RADIUS_METERS * Math.sin(a),
      ]);
    }

    for (const other of rankedStations) {
      if (other.stationId === station.stationId) continue;
      // quick distance skip
      const rough = distance(station.coordinates, other.coordinates, { units: "meters" });
      if (rough > WALK_RADIUS_METERS * 2.5) continue;
      const q = project(other.coordinates[0], other.coordinates[1], lon0, lat0);
      const dx = q[0] - center[0];
      const dy = q[1] - center[1];
      if (dx === 0 && dy === 0) continue; // should have been caught
      const c = (q[0] * q[0] + q[1] * q[1] - center[0] * center[0] - center[1] * center[1]) / 2;
      cell = clipHalfPlane(cell, dx, dy, c);
      if (cell.length < 3) break;
    }

    const ring = closeRing(cell);
    if (ring.length < 4) {
      throw new Error(`駅圏ポリゴンが不正です: ${station.stationId} (${station.stationName})`);
    }
    // validate center inside
    if (!pointInRing(center, ring)) {
      throw new Error(`駅中心が駅圏ポリゴン外です: ${station.stationId} (${station.stationName})`);
    }
    // validate area
    if (ringArea(ring) <= 0) {
      throw new Error(`駅圏ポリゴンの面積が0です: ${station.stationId} (${station.stationName})`);
    }
    // validate coords range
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
        throw new Error(
          `駅圏ポリゴン座標が範囲外です: ${station.stationId} (${station.stationName})`,
        );
      }
    }

    return {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [outRing] },
      properties: {
        stationId: station.stationId,
        stationName: station.stationName,
        rank: station.rank,
        passengersPerDay: station.passengersPerDay,
        passengerYear: 2024,
        centerLon: station.coordinates[0],
        centerLat: station.coordinates[1],
        median: med,
        count: pts.length,
        l01Count,
        l02Count,
      },
    };
  });

  // ensure 500/expected count one-per-station
  const ids = new Set<string>();
  for (const a of areas) {
    if (ids.has(a.properties.stationId))
      throw new Error(`駅面が重複しています: ${a.properties.stationId}`);
    ids.add(a.properties.stationId);
  }

  return { areas, points: assignedPoints, assignments, outsideCount };
}
