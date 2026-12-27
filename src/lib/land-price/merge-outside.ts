import type { MultiPolygon, Polygon, Position } from "geojson";
import { geometryBounds } from "./geometry.ts";
import type { AreaFeature } from "./jr-zones.ts";

type Shape = Polygon | MultiPolygon;
const polygons = (g: Shape) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
const rad = Math.PI / 180;
const earthRadiusKm = 6371.0088;

function ringArea(ring: Position[]) {
  // Subtract a local origin to retain precision for very thin remnants.
  const origin = Math.sin(ring[0][1] * rad);
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = ring[i - 1],
      [u, v] = ring[i];
    sum += (u - x) * (Math.sin(v * rad) + Math.sin(y * rad) - 2 * origin);
  }
  return (Math.abs(sum) * rad * earthRadiusKm ** 2) / 2;
}

export function outsideAreaKm2(g: Shape) {
  return polygons(g).reduce(
    (sum, [outer, ...holes]) => sum + ringArea(outer) - holes.reduce((v, h) => v + ringArea(h), 0),
    0,
  );
}

export type Boundary = {
  lines: Position[][];
  hidden: Map<Position, [number, number][]>;
};
type Candidate = Boundary & { id: string; fill: Shape; priced: boolean };
type Cut = [Position, number, number];

// The municipality subtraction can split an edge at either end. Compare
// overlapping intervals on the original segment, ignoring point contacts.
function sharedSegments(lines: Position[][], rings: Position[][], cos: number) {
  const cuts: Cut[] = [],
    other: Cut[] = [];
  let length = 0;
  for (const line of lines)
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i - 1],
        end = line[i];
      const dx = (end[0] - x) * cos,
        dy = end[1] - y;
      const size = Math.hypot(dx, dy);
      if (!size) continue;
      for (const ring of rings)
        for (let j = 1; j < ring.length; j++) {
          const a = ring[j - 1],
            b = ring[j];
          const ax = (a[0] - x) * cos,
            ay = a[1] - y,
            bx = (b[0] - x) * cos,
            by = b[1] - y;
          // Sub-millimetre tolerance for floating-point intersections.
          if (
            Math.abs(ax * dy - ay * dx) > size * 1e-9 ||
            Math.abs(bx * dy - by * dx) > size * 1e-9
          )
            continue;
          const u = (ax * dx + ay * dy) / size,
            v = (bx * dx + by * dy) / size;
          const lo = Math.max(0, Math.min(u, v)),
            hi = Math.min(size, Math.max(u, v));
          if (hi - lo <= 1e-12) continue;
          length += hi - lo;
          cuts.push([end, lo / size, hi / size]);
          const start = (lo - u) / (v - u),
            stop = (hi - u) / (v - u);
          other.push([b, Math.max(0, Math.min(start, stop)), Math.min(1, Math.max(start, stop))]);
        }
    }
  return { length, cuts, other };
}

function hide(zone: Boundary, cuts: Cut[]) {
  for (const [vertex, a, b] of cuts) {
    if (!zone.hidden.has(vertex)) zone.hidden.set(vertex, []);
    zone.hidden.get(vertex)!.push([a, b]);
  }
}

// Check the point count for the entire municipality, then test area and
// adjacency separately for each connected piece, including exclaves.
export function mergeOutside(areas: AreaFeature[], candidates: Candidate[]) {
  const remaining = new Map<string, MultiPolygon | null>();
  const indexed = candidates.map((zone) => ({ zone, bbox: geometryBounds(zone.fill) }));
  const additions = new Map<Candidate, Position[][][]>();
  for (const { properties: p, geometry } of areas) {
    if (p.kind !== "outside" || p.displayCount) continue;
    const parts = polygons(geometry);
    const kept = parts.filter((rings) => {
      const part: Polygon = { type: "Polygon", coordinates: rings };
      if (outsideAreaKm2(part) > 0.2) return true;
      const [w, s, e, n] = geometryBounds(part);
      const cos = Math.cos(((s + n) * rad) / 2);
      let best;
      for (const { zone, bbox } of indexed) {
        if (bbox[0] > e + 1e-9 || bbox[2] < w - 1e-9 || bbox[1] > n + 1e-9 || bbox[3] < s - 1e-9)
          continue;
        const match = sharedSegments(zone.lines, rings, cos);
        if (!match.length) continue;
        if (
          !best ||
          (zone.priced !== best.zone.priced
            ? zone.priced
            : match.length > best.length ||
              (match.length === best.length && zone.id < best.zone.id))
        )
          best = { zone, ...match };
      }
      if (!best) return true;
      const { zone, cuts, other } = best;
      hide(zone, cuts);
      hide(zone, other);
      if (!additions.has(zone)) additions.set(zone, []);
      additions.get(zone)!.push(rings);
      return false;
    });
    if (kept.length !== parts.length)
      remaining.set(p.areaId, kept.length ? { type: "MultiPolygon", coordinates: kept } : null);
  }
  // Append only after matching so fragments cannot form chains.
  for (const [zone, parts] of additions) {
    zone.fill = { type: "MultiPolygon", coordinates: [...polygons(zone.fill), ...parts] };
    zone.lines = [...zone.lines, ...parts.flat()];
  }
  return remaining;
}
