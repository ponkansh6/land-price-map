import distance from "@turf/distance";
import type { Feature, MultiLineString, MultiPolygon, Polygon } from "geojson";
import polygonClipping from "polygon-clipping";
import type { LandPoint } from "./data";
import type { Station } from "./jr-stations";

export const WALK_RADIUS_METERS = 1200;

export function classifyDistance(distance: number | null): "inside" | "outside" {
  return distance !== null && distance <= WALK_RADIUS_METERS ? "inside" : "outside";
}

export function nearestStation(coordinates: [number, number], stations: Station[]): Station | null {
  const ranked = stations
    .map((station) => ({
      station,
      meters: distance(coordinates, station.coordinates, { units: "meters" }),
    }))
    .filter((item) => item.meters <= WALK_RADIUS_METERS)
    .sort((a, b) => a.meters - b.meters || a.station.stationId.localeCompare(b.station.stationId));
  return ranked[0]?.station ?? null;
}

function stationGrid(stations: Station[]): (coordinates: [number, number]) => Station[] {
  const step = 0.02;
  const cells = new Map<string, Station[]>();
  const key = (x: number, y: number) => `${x}:${y}`;
  for (const station of stations) {
    const x = Math.floor(station.coordinates[0] / step);
    const y = Math.floor(station.coordinates[1] / step);
    const cell = cells.get(key(x, y)) ?? [];
    cell.push(station);
    cells.set(key(x, y), cell);
  }
  return ([lon, lat]) => {
    const x = Math.floor(lon / step);
    const y = Math.floor(lat / step);
    const nearby: Station[] = [];
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) nearby.push(...(cells.get(key(x + dx, y + dy)) ?? []));
    return nearby;
  };
}

export type Zone = "inside" | "outside";
export type ZoneProperties = {
  code: string;
  name: string;
  zone: Zone;
  stationId: string | null;
  stationName: string | null;
  median: number | null;
  count: number;
  totalMedian: number | null;
  totalCount: number;
};

type InputArea = Feature<Polygon | MultiPolygon, { code: string; name: string }>;
type ZoneFeature = Feature<Polygon | MultiPolygon, ZoneProperties>;
export type MunicipalOutline = Feature<MultiLineString, { code: string; name: string }>;
type Ring = [number, number][];
type PolygonCoords = Ring[];
type MultiCoords = PolygonCoords[];

function ringsOf(geometry: Polygon | MultiPolygon): MultiCoords {
  return geometry.type === "Polygon"
    ? [geometry.coordinates as Ring[]]
    : (geometry.coordinates as Ring[][]);
}

function project(lon: number, lat: number, lon0: number, lat0: number): [number, number] {
  return [
    Math.round((lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180) * 100) / 100,
    Math.round((lat - lat0) * 110574 * 100) / 100,
  ];
}
function unproject(x: number, y: number, lon0: number, lat0: number): [number, number] {
  return [lon0 + x / (111320 * Math.cos((lat0 * Math.PI) / 180)), lat0 + y / 110574];
}
function boundsOf(polygon: PolygonCoords): [number, number, number, number] {
  return polygon
    .flat()
    .reduce(
      (b, p) => [
        Math.min(b[0], p[0]),
        Math.min(b[1], p[1]),
        Math.max(b[2], p[0]),
        Math.max(b[3], p[1]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
}
function intersectsBounds(
  a: [number, number, number, number],
  b: [number, number, number, number],
) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}
function clipHalfPlane(
  poly: [number, number][],
  nx: number,
  ny: number,
  c: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const fa = nx * a[0] + ny * a[1] - c,
      fb = nx * b[0] + ny * b[1] - c;
    if (fa <= 1e-7) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out.filter(
    (point, index) =>
      index === 0 || Math.hypot(point[0] - out[index - 1][0], point[1] - out[index - 1][1]) > 0.001,
  );
}

export function buildZoneFeatures(
  areas: InputArea[],
  points: LandPoint[],
  stations: Station[],
): {
  areas: ZoneFeature[];
  outlines: MunicipalOutline[];
  assignments: Map<string, Station | null>;
} {
  const assignments = new Map<string, Station | null>();
  const stationsNear = stationGrid(stations);
  for (const point of points) {
    const station = nearestStation(point.coordinates, stationsNear(point.coordinates));
    assignments.set(point.id, station);
  }
  const prices = new Map<string, number[]>();
  for (const point of points) {
    const station = assignments.get(point.id);
    const key = station ? `${point.code}:inside:${station.stationId}` : `${point.code}:outside`;
    prices.set(key, [...(prices.get(key) ?? []), point.price]);
  }
  const median = (values: number[]): number | null => {
    const sorted = [...values].sort((a, b) => a - b),
      mid = sorted.length >> 1;
    return sorted.length
      ? sorted.length % 2
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2
      : null;
  };
  const total = new Map<string, number[]>();
  for (const point of points)
    total.set(point.code, [...(total.get(point.code) ?? []), point.price]);
  const output: ZoneFeature[] = [];
  const outlines: MunicipalOutline[] = [];
  for (const area of areas) {
    const code = area.properties.code;
    const stats = (zone: Zone, station: Station | null) => {
      const key = station ? `${code}:inside:${station.stationId}` : `${code}:outside`;
      const values = prices.get(key) ?? [];
      return {
        code,
        name: area.properties.name,
        zone,
        stationId: station?.stationId ?? null,
        stationName: station?.stationName ?? null,
        median: median(values),
        count: values.length,
        totalMedian: median(total.get(code) ?? []),
        totalCount: total.get(code)?.length ?? 0,
      };
    };
    const source = ringsOf(area.geometry).map((poly) =>
      poly.map((ring) => ring.map(([x, y]) => [x, y] as [number, number])),
    );
    outlines.push({
      type: "Feature",
      geometry: {
        type: "MultiLineString",
        coordinates: source.flatMap((polygon) => polygon) as never,
      },
      properties: { code, name: area.properties.name },
    });
    const all = source.flat(2);
    const lon0 = all.reduce((n, p) => n + p[0], 0) / all.length,
      lat0 = all.reduce((n, p) => n + p[1], 0) / all.length;
    const planar: MultiCoords = source.map((poly) =>
      poly.map((ring) => ring.map(([x, y]) => project(x, y, lon0, lat0))),
    );
    const planarParts = planar.map((polygon) => ({ polygon, bounds: boundsOf(polygon) }));
    const bounds = all.reduce(
      (b, p) => [
        Math.min(b[0], p[0]),
        Math.min(b[1], p[1]),
        Math.max(b[2], p[0]),
        Math.max(b[3], p[1]),
      ],
      [180, 90, -180, -90],
    );
    const candidates = stations.filter((s) => {
      const padLon = 0.03 / Math.max(0.2, Math.cos((lat0 * Math.PI) / 180));
      return (
        s.coordinates[0] >= bounds[0] - padLon &&
        s.coordinates[0] <= bounds[2] + padLon &&
        s.coordinates[1] >= bounds[1] - 0.025 &&
        s.coordinates[1] <= bounds[3] + 0.025
      );
    });
    for (const station of candidates) {
      const center = project(...station.coordinates, lon0, lat0);
      let cell: [number, number][] = [
        [center[0] - 5000, center[1] - 5000],
        [center[0] + 5000, center[1] - 5000],
        [center[0] + 5000, center[1] + 5000],
        [center[0] - 5000, center[1] + 5000],
      ];
      for (const other of candidates) {
        if (other.stationId === station.stationId) continue;
        const q = project(...other.coordinates, lon0, lat0),
          dx = q[0] - center[0],
          dy = q[1] - center[1];
        if (dx * dx + dy * dy > 4800 * 4800) continue;
        cell = clipHalfPlane(
          cell,
          dx,
          dy,
          (q[0] * q[0] + q[1] * q[1] - center[0] * center[0] - center[1] * center[1]) / 2,
        );
        if (cell.length < 3) break;
      }
      if (cell.length < 3) continue;
      const circle: [number, number][] = [];
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12;
        circle.push([
          center[0] + WALK_RADIUS_METERS * Math.cos(a),
          center[1] + WALK_RADIUS_METERS * Math.sin(a),
        ]);
      }
      const cellParts: MultiCoords = [];
      const circleFeature: MultiCoords = [[circle.concat([circle[0]])]];
      const cellBounds: [number, number, number, number] = [
        center[0] - WALK_RADIUS_METERS,
        center[1] - WALK_RADIUS_METERS,
        center[0] + WALK_RADIUS_METERS,
        center[1] + WALK_RADIUS_METERS,
      ];
      for (const { polygon: municipalPolygon, bounds: municipalBounds } of planarParts) {
        if (!intersectsBounds(municipalBounds, cellBounds)) continue;
        const clippedCell = polygonClipping.intersection(
          [[cell.concat([cell[0]])]],
          [municipalPolygon],
        ) as MultiCoords;
        if (!clippedCell.length) continue;
        let clipped: MultiCoords;
        try {
          clipped = polygonClipping.intersection(clippedCell, circleFeature) as MultiCoords;
        } catch (error) {
          throw new Error(
            `駅圏分割失敗 code=${code} station=${station.stationId} name=${station.stationName}: ${String(error)}`,
          );
        }
        cellParts.push(...clipped);
      }
      if (!cellParts.length) continue;
      output.push({
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: cellParts.map((poly) =>
            poly.map((ring) => ring.map(([x, y]) => unproject(x, y, lon0, lat0))),
          ) as never,
        },
        properties: stats("inside", station),
      });
    }
    if (planar.length)
      output.push({
        type: "Feature",
        geometry: {
          type: "MultiPolygon",
          coordinates: planar.map((poly) =>
            poly.map((ring) => ring.map(([x, y]) => unproject(x, y, lon0, lat0))),
          ) as never,
        },
        properties: stats("outside", null),
      });
  }
  return { areas: output, outlines, assignments };
}
