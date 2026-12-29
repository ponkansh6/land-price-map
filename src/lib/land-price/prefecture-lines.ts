import type { MultiPolygon, Polygon } from "geojson";
import {
  geometryBounds,
  isRecord,
  pointInGeometry,
  validGeometry,
  validPosition,
} from "./geometry.ts";

// Prefecture borders hidden inside station zones (plan 18). The lines are
// extracted once from the municipalities before station zones are cut out
// (data/prefecture-lines.json), then clipped to the displayed zone faces
// when the delivery data is generated. The browser only draws the result.

export type PrefectureLine = {
  prefectures: [string, string];
  coordinates: number[][];
};

export type AmbiguousEdge = {
  coordinates: [number[], number[]];
  codes: string[];
};

type MunicipalityShape = { code: string; geometry: Polygon | MultiPolygon };
type Segment = { code: string; a: number[]; b: number[] };

const pointKey = (p: number[]) => `${p[0]},${p[1]}`;
const edgeKey = (a: number[], b: number[]) => {
  const x = pointKey(a);
  const y = pointKey(b);
  return x < y ? `${x};${y}` : `${y};${x}`;
};
const clean = (p: number[]) => [p[0] + 0, p[1] + 0];
const comparePoint = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1];

function rings(geometry: Polygon | MultiPolygon) {
  return geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
}

// Split a segment at endpoints of other segments lying on it, so a border
// whose one side has an intermediate vertex still matches in full.
function splitSegment(segment: Segment, endpoints: Map<string, number[][]>): Segment[] {
  const { a, b } = segment;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (!length) return [];
  const cell = 0.005;
  const steps = Math.max(1, Math.ceil(length / cell));
  const candidates = new Map<string, number[]>();
  for (let s = 0; s <= steps; s++) {
    const x = a[0] + (dx * s) / steps;
    const y = a[1] + (dy * s) / steps;
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const p of endpoints.get(`${cx + i},${cy + j}`) ?? []) candidates.set(pointKey(p), p);
  }
  const splits: Array<{ t: number; p: number[] }> = [];
  for (const p of candidates.values()) {
    const px = p[0] - a[0];
    const py = p[1] - a[1];
    const t = (px * dx + py * dy) / (length * length);
    if (t <= 1e-9 || t >= 1 - 1e-9) continue;
    const cross = Math.abs(dx * py - dy * px);
    if (cross > 1e-9 * length * Math.max(1, Math.hypot(px, py))) continue;
    splits.push({ t, p });
  }
  if (!splits.length) return [segment];
  splits.sort((x, y) => x.t - y.t);
  const points = [a, ...splits.map(({ p }) => p), b];
  const out: Segment[] = [];
  for (let i = 1; i < points.length; i++)
    if (pointKey(points[i - 1]) !== pointKey(points[i]))
      out.push({ code: segment.code, a: points[i - 1], b: points[i] });
  return out;
}

function joinSegments(segments: Array<{ pair: [string, string]; a: number[]; b: number[] }>) {
  const byPair = new Map<string, typeof segments>();
  for (const s of segments) {
    const key = s.pair.join("-");
    if (!byPair.has(key)) byPair.set(key, []);
    byPair.get(key)!.push(s);
  }
  const lines: PrefectureLine[] = [];
  for (const group of byPair.values()) {
    group.sort(
      (x, y) =>
        comparePoint(
          comparePoint(x.a, x.b) <= 0 ? x.a : x.b,
          comparePoint(y.a, y.b) <= 0 ? y.a : y.b,
        ) ||
        comparePoint(
          comparePoint(x.a, x.b) <= 0 ? x.b : x.a,
          comparePoint(y.a, y.b) <= 0 ? y.b : y.a,
        ),
    );
    const adjacency = new Map<string, Array<{ edge: number; to: number[] }>>();
    group.forEach(({ a, b }, edge) => {
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const key = pointKey(from);
        if (!adjacency.has(key)) adjacency.set(key, []);
        adjacency.get(key)!.push({ edge, to });
      }
    });
    for (const list of adjacency.values())
      list.sort((x, y) => comparePoint(x.to, y.to) || x.edge - y.edge);
    const used = new Set<number>();
    const walk = (start: number[], first: { edge: number; to: number[] }) => {
      const coordinates = [clean(start)];
      let current = start;
      let step: { edge: number; to: number[] } | undefined = first;
      while (step && !used.has(step.edge)) {
        used.add(step.edge);
        coordinates.push(clean(step.to));
        current = step.to;
        const next = adjacency.get(pointKey(current)) ?? [];
        // Stop at branches and triple-prefecture points.
        step = next.length === 2 ? next.find(({ edge }) => !used.has(edge)) : undefined;
      }
      return coordinates;
    };
    const starts = [...adjacency.entries()]
      .filter(([, list]) => list.length !== 2)
      .map(([key]) => key)
      .sort();
    for (const key of starts)
      for (const step of adjacency.get(key)!) {
        if (used.has(step.edge)) continue;
        const start = group[step.edge].a;
        const from = pointKey(start) === key ? start : group[step.edge].b;
        lines.push({ prefectures: group[0].pair, coordinates: walk(from, step) });
      }
    group.forEach(({ a }, edge) => {
      if (used.has(edge)) return;
      const step = adjacency.get(pointKey(a))!.find((s) => s.edge === edge)!;
      lines.push({ prefectures: group[0].pair, coordinates: walk(a, step) });
    });
  }
  for (const line of lines) {
    const c = line.coordinates;
    if (c.length > 2 && pointKey(c[0]) === pointKey(c[c.length - 1])) {
      // Closed loop: rotate to the smallest point for a stable output.
      let min = 0;
      for (let i = 1; i < c.length - 1; i++) if (comparePoint(c[i], c[min]) < 0) min = i;
      const rotated = [...c.slice(min, -1), ...c.slice(0, min)];
      rotated.push([...rotated[0]]);
      if (comparePoint(rotated[1], rotated[rotated.length - 2]) > 0) rotated.reverse();
      line.coordinates = rotated;
    } else if (comparePoint(c[0], c[c.length - 1]) > 0) c.reverse();
  }
  lines.sort(
    (x, y) =>
      x.prefectures.join("-").localeCompare(y.prefectures.join("-"), "en") ||
      JSON.stringify(x.coordinates).localeCompare(JSON.stringify(y.coordinates), "en"),
  );
  return lines;
}

export function extractPrefectureLines(municipalities: MunicipalityShape[]): {
  lines: PrefectureLine[];
  ambiguous: AmbiguousEdge[];
} {
  const segments: Segment[] = [];
  for (const { code, geometry } of municipalities) {
    if (!/^\d{5}$/.test(code) || !validGeometry(geometry))
      throw new Error(`行政区域データが不正です: ${code}`);
    for (const ring of rings(geometry))
      for (let i = 1; i < ring.length; i++)
        if (pointKey(ring[i - 1]) !== pointKey(ring[i]))
          segments.push({ code, a: ring[i - 1], b: ring[i] });
  }
  const ownersOf = (list: Segment[]) => {
    const owners = new Map<string, { a: number[]; b: number[]; codes: Set<string> }>();
    for (const { code, a, b } of list) {
      const key = edgeKey(a, b);
      if (!owners.has(key)) owners.set(key, { a, b, codes: new Set() });
      owners.get(key)!.codes.add(code);
    }
    return owners;
  };
  const exact = ownersOf(segments);
  const endpoints = new Map<string, number[][]>();
  const cell = 0.005;
  for (const { a, b } of segments)
    for (const p of [a, b]) {
      const key = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
      if (!endpoints.has(key)) endpoints.set(key, []);
      endpoints.get(key)!.push(p);
    }
  const resolved: Segment[] = [];
  for (const segment of segments) {
    // Only unmatched segments can hide a partial overlap.
    if (exact.get(edgeKey(segment.a, segment.b))!.codes.size > 1) resolved.push(segment);
    else resolved.push(...splitSegment(segment, endpoints));
  }
  const shared: Array<{ pair: [string, string]; a: number[]; b: number[] }> = [];
  const ambiguous: AmbiguousEdge[] = [];
  for (const { a, b, codes } of ownersOf(resolved).values()) {
    const list = [...codes].sort();
    const prefs = [...new Set(list.map((code) => code.slice(0, 2)))].sort();
    if (prefs.length < 2) continue;
    if (list.length === 2 && prefs.length === 2) shared.push({ pair: [prefs[0], prefs[1]], a, b });
    else ambiguous.push({ coordinates: [clean(a), clean(b)], codes: list });
  }
  ambiguous.sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y), "en"));
  return { lines: joinSegments(shared), ambiguous };
}

const GENERATE = "pnpm data:prepare-prefecture-lines";

export function readPrefectureLines(value: unknown): PrefectureLine[] {
  const fail = () => {
    throw new Error(`県境線データが不正です。${GENERATE} を実行してください`);
  };
  if (!isRecord(value) || !Array.isArray(value.lines) || !value.lines.length) fail();
  const lines = (value as { lines: unknown[] }).lines;
  return lines.map((line) => {
    if (!isRecord(line)) fail();
    const { prefectures, coordinates } = line as Record<string, unknown>;
    if (
      !Array.isArray(prefectures) ||
      prefectures.length !== 2 ||
      !prefectures.every((p) => typeof p === "string" && /^\d{2}$/.test(p)) ||
      prefectures[0] >= prefectures[1] ||
      !Array.isArray(coordinates) ||
      coordinates.length < 2 ||
      !coordinates.every(validPosition) ||
      coordinates.some(
        (p, i) => i > 0 && pointKey(p as number[]) === pointKey(coordinates[i - 1] as number[]),
      )
    )
      fail();
    return {
      prefectures: prefectures as [string, string],
      coordinates: (coordinates as number[][]).map(clean),
    };
  });
}

export type ZoneFace = {
  areaId: string;
  kind: string;
  geometry: Polygon | MultiPolygon | null;
};

type PreparedZone = {
  areaId: string;
  rank: number;
  geometry: Polygon | MultiPolygon;
  bbox: [number, number, number, number];
  edges: Array<[number[], number[]]>;
};

const cross = (a: number[], b: number[]) => a[0] * b[1] - a[1] * b[0];

function onBoundary(point: number[], edges: PreparedZone["edges"]) {
  return edges.some(([c, d]) => {
    const ex = d[0] - c[0];
    const ey = d[1] - c[1];
    const length = Math.hypot(ex, ey);
    if (!length) return false;
    const px = point[0] - c[0];
    const py = point[1] - c[1];
    return (
      Math.abs(ex * py - ey * px) / length < 1e-12 &&
      px * ex + py * ey >= -1e-12 &&
      px * ex + py * ey <= length * length + 1e-12
    );
  });
}

// Parameter intervals of segment a-b lying strictly inside the face.
// Intervals running along the face outline are excluded: the existing
// outline already draws them.
function insideIntervals(a: number[], b: number[], zone: PreparedZone): Array<[number, number]> {
  const r = [b[0] - a[0], b[1] - a[1]];
  const ts = [0, 1];
  for (const [c, d] of zone.edges) {
    const s = [d[0] - c[0], d[1] - c[1]];
    const q = [c[0] - a[0], c[1] - a[1]];
    const denom = cross(r, s);
    if (Math.abs(denom) > 1e-18) {
      const t = cross(q, s) / denom;
      const u = cross(q, r) / denom;
      if (t >= -1e-12 && t <= 1 + 1e-12 && u >= -1e-12 && u <= 1 + 1e-12)
        ts.push(Math.min(1, Math.max(0, t)));
    } else if (Math.abs(cross(q, r)) <= 1e-12 * Math.hypot(r[0], r[1])) {
      // Collinear: split at the overlapping part's ends.
      const length2 = r[0] * r[0] + r[1] * r[1];
      for (const p of [c, d]) {
        const t = ((p[0] - a[0]) * r[0] + (p[1] - a[1]) * r[1]) / length2;
        if (t > 0 && t < 1) ts.push(t);
      }
    }
  }
  ts.sort((x, y) => x - y);
  const points = ts.filter((t, i) => i === 0 || t - ts[i - 1] > 1e-12);
  const intervals: Array<[number, number]> = [];
  for (let i = 1; i < points.length; i++) {
    const [t0, t1] = [points[i - 1], points[i]];
    if (t1 - t0 <= 1e-12) continue;
    const mid = (t0 + t1) / 2;
    const point: [number, number] = [a[0] + r[0] * mid, a[1] + r[1] * mid];
    if (!onBoundary(point, zone.edges) && pointInGeometry(point, zone.geometry))
      intervals.push([t0, t1]);
  }
  return intervals;
}

const round7 = (p: number[]) => [
  Math.round(p[0] * 1e7) / 1e7 + 0,
  Math.round(p[1] * 1e7) / 1e7 + 0,
];

/**
 * Clip prefecture lines to the displayed station/wide faces. Where faces
 * overlap, each part is drawn once, owned by the frontmost face
 * (station before wide, then areaId order). Returns MultiLineString
 * coordinates per areaId, only for areas that have a line.
 */
export function clipPrefectureLines(
  lines: PrefectureLine[],
  zones: ZoneFace[],
): Map<string, number[][][]> {
  const prepared: PreparedZone[] = zones
    .filter((z) => (z.kind === "station" || z.kind === "wide") && z.geometry)
    .map((z) => ({
      areaId: z.areaId,
      rank: z.kind === "station" ? 0 : 1,
      geometry: z.geometry!,
      bbox: geometryBounds(z.geometry!),
      edges: rings(z.geometry!).flatMap((ring) =>
        ring.slice(1).map((p, i) => [ring[i], p] as [number[], number[]]),
      ),
    }))
    .sort((x, y) => x.rank - y.rank || x.areaId.localeCompare(y.areaId, "en"));
  const cell = 0.1;
  const grid = new Map<string, PreparedZone[]>();
  for (const zone of prepared) {
    const [w, s, e, n] = zone.bbox;
    for (let x = Math.floor(w / cell); x <= Math.floor(e / cell); x++)
      for (let y = Math.floor(s / cell); y <= Math.floor(n / cell); y++) {
        const key = `${x},${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key)!.push(zone);
      }
  }
  const pieces = new Map<string, Array<{ pair: string; coordinates: number[][] }>>();
  const open = new Map<string, number[][]>();
  const pushLine = (areaId: string, pair: string, line: number[][]) => {
    const deduped = line.filter((p, i) => i === 0 || pointKey(p) !== pointKey(line[i - 1]));
    if (deduped.length < 2) return;
    if (!pieces.has(areaId)) pieces.set(areaId, []);
    pieces.get(areaId)!.push({ pair, coordinates: deduped });
  };
  lines.forEach((line, lineIndex) => {
    for (let i = 1; i < line.coordinates.length; i++) {
      const a = line.coordinates[i - 1];
      const b = line.coordinates[i];
      const bbox: [number, number, number, number] = [
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
      ];
      const candidates = new Set<PreparedZone>();
      for (let x = Math.floor(bbox[0] / cell); x <= Math.floor(bbox[2] / cell); x++)
        for (let y = Math.floor(bbox[1] / cell); y <= Math.floor(bbox[3] / cell); y++)
          for (const zone of grid.get(`${x},${y}`) ?? [])
            if (
              zone.bbox[0] <= bbox[2] &&
              zone.bbox[2] >= bbox[0] &&
              zone.bbox[1] <= bbox[3] &&
              zone.bbox[3] >= bbox[1]
            )
              candidates.add(zone);
      const perZone = [...candidates]
        .sort((x, y) => x.rank - y.rank || x.areaId.localeCompare(y.areaId, "en"))
        .map((zone) => ({ zone, intervals: insideIntervals(a, b, zone) }))
        .filter(({ intervals }) => intervals.length);
      if (!perZone.length) continue;
      const splits = [...new Set(perZone.flatMap(({ intervals }) => intervals.flat()))].sort(
        (x, y) => x - y,
      );
      const assigned: Array<{ zone: PreparedZone; t0: number; t1: number }> = [];
      for (let j = 1; j < splits.length; j++) {
        const [t0, t1] = [splits[j - 1], splits[j]];
        if (t1 - t0 <= 1e-12) continue;
        const mid = (t0 + t1) / 2;
        const owner = perZone.find(({ intervals }) =>
          intervals.some(([s, e]) => s <= mid && mid <= e),
        );
        if (!owner) continue;
        const last = assigned[assigned.length - 1];
        if (last && last.zone === owner.zone && Math.abs(last.t1 - t0) <= 1e-12) last.t1 = t1;
        else assigned.push({ zone: owner.zone, t0, t1 });
      }
      const at = (t: number) => round7([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      for (const { zone, t0, t1 } of assigned) {
        const key = `${zone.areaId}|${lineIndex}`;
        const current = open.get(key);
        if (current && t0 <= 1e-12) {
          current.push(at(t1));
          if (t1 < 1 - 1e-12) {
            pushLine(zone.areaId, line.prefectures.join("|"), current);
            open.delete(key);
          }
        } else {
          if (current) pushLine(zone.areaId, line.prefectures.join("|"), current);
          const started = [at(t0), at(t1)];
          if (t1 >= 1 - 1e-12) open.set(key, started);
          else {
            pushLine(zone.areaId, line.prefectures.join("|"), started);
            open.delete(key);
          }
        }
      }
      // Close open lines of zones that do not continue on this segment.
      for (const [key, current] of open) {
        const [areaId, index] = key.split("|");
        if (Number(index) !== lineIndex) continue;
        if (!assigned.some(({ zone, t0 }) => zone.areaId === areaId && t0 <= 1e-12)) {
          pushLine(areaId, line.prefectures.join("|"), current);
          open.delete(key);
        }
      }
    }
    for (const [key, current] of open) {
      if (Number(key.split("|")[1]) !== lineIndex) continue;
      pushLine(key.split("|")[0], line.prefectures.join("|"), current);
      open.delete(key);
    }
  });
  // Join pieces of the same prefecture pair meeting at an endpoint
  // (source lines split at a branch) so caps do not leave a gap at the
  // junction. Pieces of different pairs meeting at a triple point stay
  // separate elements.
  const result = new Map<string, number[][][]>();
  for (const [areaId, areaPieces] of pieces) {
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < areaPieces.length; i++) {
        for (let j = 0; j < areaPieces.length; j++) {
          if (i === j || areaPieces[i].pair !== areaPieces[j].pair) continue;
          const a = areaPieces[i].coordinates;
          const b = areaPieces[j].coordinates;
          if (pointKey(a[0]) === pointKey(a[a.length - 1])) continue;
          if (pointKey(b[0]) === pointKey(b[b.length - 1])) continue;
          let joined: number[][] | null = null;
          if (pointKey(a[a.length - 1]) === pointKey(b[0])) joined = [...a, ...b.slice(1)];
          else if (pointKey(a[a.length - 1]) === pointKey(b[b.length - 1]))
            joined = [...a, ...[...b].reverse().slice(1)];
          if (!joined) continue;
          const pair = areaPieces[i].pair;
          areaPieces.splice(Math.max(i, j), 1);
          areaPieces.splice(Math.min(i, j), 1, { pair, coordinates: joined });
          merged = true;
          break outer;
        }
      }
    }
    result.set(
      areaId,
      areaPieces.map(({ coordinates }) => coordinates),
    );
  }
  const compareLine = (x: number[][], y: number[][]) => {
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const d = comparePoint(x[i], y[i]);
      if (d) return d;
    }
    return x.length - y.length;
  };
  for (const linesForArea of result.values()) linesForArea.sort(compareLine);
  return result;
}
