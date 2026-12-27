import { mergeOutside, type Boundary } from "./merge-outside.ts";
import distance from "@turf/distance";
import type { Position } from "geojson";
import type { OverviewArea } from "./area-details.ts";
import type { PointFeature } from "./collections.ts";
import {
  classifyDistance,
  project,
  WALK_RADIUS_METERS,
  WIDE_RADIUS_METERS,
  type AreaFeature,
  type StationAreaProperties,
  type WideAreaProperties,
} from "./jr-zones.ts";

type Station = StationAreaProperties | WideAreaProperties;
type Display = NonNullable<OverviewArea["coastalDisplay"]>;
type Zone = Boundary & {
  id: string;
  priced: boolean;
  p: Station;
  fill: Display["fill"];
};
type Edge = { start: number; end: number; vertex: Position; reverse: boolean };

// Each cell was clipped in its own local projection. Find edges on its
// bisector, then compare intervals on a common axis in metres.
function edges(a: Zone, b: Zone, latitude: number) {
  const { centerLon: x, centerLat: y } = a.p;
  const [dx, dy] = project(b.p.centerLon, b.p.centerLat, x, y);
  const length = Math.hypot(dx, dy);
  const [u] = project(b.p.centerLon, b.p.centerLat, x, latitude);
  const vy = dy;
  const scale = Math.hypot(u, vy);
  const result: Edge[] = [];
  if (!length) return result;
  for (const line of a.lines) {
    let previous: number | undefined;
    for (const vertex of line) {
      const [px, py] = project(vertex[0], vertex[1], x, y);
      // Wide polygons are rounded to a 1e-7 degree grid.
      if (Math.abs((px * dx + py * dy) / length - length / 2) > 0.02) {
        previous = undefined;
        continue;
      }
      const [mx, my] = project(vertex[0], vertex[1], (x + b.p.centerLon) / 2, latitude);
      const t = (my * u - mx * vy) / scale;
      if (previous !== undefined)
        result.push({
          start: Math.min(previous, t),
          end: Math.max(previous, t),
          vertex,
          reverse: t < previous,
        });
      previous = t;
    }
  }
  return result;
}

function sharedBoundary(a: Zone, b: Zone) {
  const lat = (a.p.centerLat + b.p.centerLat) / 2;
  const left = edges(a, b, lat),
    right = edges(b, a, lat);
  let length = 0;
  const hidden: [Zone, Position, [number, number]][] = [];
  function hide(zone: Zone, edge: Edge, start: number, end: number) {
    const span = edge.end - edge.start;
    const from = (start - edge.start) / span,
      to = (end - edge.start) / span;
    hidden.push([zone, edge.vertex, edge.reverse ? [1 - to, 1 - from] : [from, to]]);
  }
  for (const l of left)
    for (const r of right) {
      const start = Math.max(l.start, -r.end),
        end = Math.min(l.end, -r.start);
      const overlap = end - start;
      if (overlap <= 0.02) continue;
      length += overlap;
      hide(a, l, start, end);
      hide(b, r, -end, -start);
    }
  return { length, hidden };
}

export function mergeZones(
  areas: AreaFeature[],
  points: PointFeature[],
  coast: Record<string, Display>,
) {
  const zones: Zone[] = [];
  for (const { properties: p, geometry: g } of areas) {
    if (p.kind === "outside") continue;
    const clip = coast[p.areaId];
    const lines = clip
      ? !clip.outline
        ? []
        : clip.outline.type === "LineString"
          ? [clip.outline.coordinates]
          : clip.outline.coordinates
      : g.type === "Polygon"
        ? g.coordinates
        : g.coordinates.flat();
    zones.push({
      id: p.areaId,
      priced: !!p.displayCount,
      p,
      lines,
      fill: clip ? clip.fill : g,
      hidden: new Map(),
    });
  }
  const targets = new Map<string, string>();
  for (const a of zones) {
    const { p } = a;
    if (p.displayCount || !a.fill) continue;
    const wide = p.kind === "wide";
    const radius = wide ? WIDE_RADIUS_METERS : WALK_RADIUS_METERS;
    const center = [p.centerLon, p.centerLat];
    if (
      !points.some(
        ({ geometry: { coordinates: c } }) =>
          Math.abs(c[1] - p.centerLat) < radius / 110000 &&
          classifyDistance(distance(center, c, { units: "meters" }), wide) ===
            (wide ? "wide" : "inside"),
      )
    )
      continue;
    let best;
    for (const b of zones) {
      if (
        !b.p.displayCount ||
        b.p.kind !== p.kind ||
        !b.fill ||
        Math.abs(b.p.centerLat - p.centerLat) > (2 * radius) / 110000 ||
        distance(center, [b.p.centerLon, b.p.centerLat], { units: "meters" }) > 2.05 * radius
      )
        continue;
      const match = sharedBoundary(a, b);
      if (
        match.length &&
        (!best ||
          match.length > best.length ||
          (match.length === best.length && b.p.areaId < best.id))
      )
        best = { ...match, id: b.p.areaId };
    }
    if (!best) continue;
    targets.set(p.areaId, best.id);
    a.priced = true;
    for (const [zone, vertex, interval] of best.hidden) {
      if (!zone.hidden.has(vertex)) zone.hidden.set(vertex, []);
      zone.hidden.get(vertex)!.push(interval);
    }
  }
  const remaining = mergeOutside(
    areas,
    zones.filter((z): z is Zone & { fill: NonNullable<Zone["fill"]> } => !!z.fill),
  );
  const merged = new Map<string, { mergedInto?: string; coastalDisplay: Display }>();
  for (const { p, fill, lines, hidden } of zones) {
    if (!hidden.size) continue;
    const coordinates: Position[][] = [];
    for (const line of lines) {
      let run: Position[] = [];
      for (let i = 1; i < line.length; i++) {
        const from = line[i - 1],
          to = line[i];
        const at = (t: number) => from.map((v, k) => v + t * (to[k] - v));
        let cursor = 0;
        for (const [start, end] of (hidden.get(to) ?? []).sort((a, b) => a[0] - b[0])) {
          if (start > cursor) {
            if (!run.length) {
              run.push(at(cursor));
              coordinates.push(run);
            }
            run.push(at(start));
          }
          run = [];
          cursor = Math.max(cursor, end);
        }
        if (cursor < 1) {
          if (!run.length) {
            run.push(at(cursor));
            coordinates.push(run);
          }
          run.push(to);
        }
      }
    }
    merged.set(p.areaId, {
      mergedInto: targets.get(p.areaId),
      coastalDisplay: {
        fill,
        outline: coordinates.length ? { type: "MultiLineString", coordinates } : null,
      },
    });
  }
  return { merged, remaining };
}
