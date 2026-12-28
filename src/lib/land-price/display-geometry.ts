import type { Polygon, MultiPolygon, Position } from "geojson";
import { pointInGeometry } from "./geometry.ts";
type Shape = Polygon | MultiPolygon;
type Input = {
  source: Shape;
  coarse: Shape | null;
  points: [number, number][];
  accept?: (shape: Shape) => boolean;
};

function tile([lon, lat]: Position, zoom: number) {
  const scale = 8192 * 2 ** zoom;
  return [
    Math.round((lon / 360 + 0.5) * scale),
    Math.round((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * scale),
  ];
}
function turn([x, y]: Position, [u, v]: Position, [a, b]: Position) {
  return (u - x) * (b - y) - (v - y) * (a - x);
}

// At the mouth of a needle the two sides can swap order on the tile grid.
// Only remove a tip if quantization actually collapses or reverses the turn.
function needle(a: Position, b: Position, c: Position) {
  const width = Math.hypot(a[0] - c[0], a[1] - c[1]);
  if (width > 0.000035 || Math.hypot(a[0] - b[0], a[1] - b[1]) <= width * 4) return false;
  for (let z = 13; z >= 8; z--) {
    if (turn(a, b, c) * turn(tile(a, z), tile(b, z), tile(c, z)) >= 0) return true;
  }
  return false;
}

// Mapshaper writes the 200 m result at 0.0001 degree precision. Use this
// grid only for matching retained vertices, never as the output coordinate.
function key([x, y]: Position) {
  return Math.round(x * 1e4) * 2e6 + Math.round(y * 1e4);
}
function rings(g: Shape) {
  return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
}

export function overviewShapes(inputs: Input[]) {
  const retained = new Set<number>();
  function retain(shape: Shape) {
    for (const ring of rings(shape)) for (const p of ring) retained.add(key(p));
  }
  for (const { source, coarse } of inputs) retain(coarse ?? source);

  // Endpoints of a shared chain are junctions, even when the third
  // polygon has a straight edge with no vertex at this location.
  const owners = new Map<number, number>();
  const shared = new Map<number, Set<number>>();
  for (const [id, { source }] of inputs.entries()) {
    for (const ring of rings(source))
      for (const p of ring) {
        const k = key(p);
        const owner = owners.get(k);
        if (owner === undefined) owners.set(k, id);
        else if (owner !== id) {
          if (!shared.has(k)) shared.set(k, new Set([owner]));
          shared.get(k)!.add(id);
        }
      }
  }
  for (const { source } of inputs) {
    for (const ring of rings(source)) {
      const n = ring.length - 1;
      for (let i = 0; i < n; i++) {
        const k = key(ring[i]),
          ids = shared.get(k);
        if (!ids || retained.has(k)) continue;
        const before = shared.get(key(ring[(i + n - 1) % n]));
        const after = shared.get(key(ring[i + 1]));
        if (ids.size > 2 || [...ids].some((id) => before?.has(id) !== after?.has(id)))
          retained.add(k);
      }
    }
  }

  function simplifyRing(ring: Position[]) {
    const n = ring.length - 1;
    const kept = ring
      .slice(0, n)
      .filter((p, i) => retained.has(key(p)) && !needle(ring[(i + n - 1) % n], p, ring[i + 1]));
    return kept.length >= 3 ? [...kept, kept[0]] : ring;
  }
  function simplifyPolygon([outer, ...holes]: Position[][]) {
    return [simplifyRing(outer), ...holes.map(simplifyRing)];
  }
  function simplify(source: Shape, coarse: Shape): Shape {
    if (source.type === "Polygon")
      return { type: "Polygon", coordinates: simplifyPolygon(source.coordinates) };
    // Match parts against this area's own output. A single shared vertex
    // would otherwise reintroduce long slivers lost during simplification.
    const anchors = new Set(rings(coarse).flatMap((r) => r.map(key)));
    const coordinates = source.coordinates
      .filter(([outer]) => new Set(outer.map(key).filter((k) => anchors.has(k))).size >= 3)
      .map(simplifyPolygon);
    return coordinates.length ? { type: "MultiPolygon", coordinates } : source;
  }

  // A protected point can force one side back to its source. Propagate its
  // vertices before publishing either side. Each pass locks more areas.
  const locked = new Set<Input>();
  let changed;
  let result: Shape[];
  do {
    changed = false;
    result = inputs.map((input) => {
      const { source, coarse, points, accept } = input;
      if (!coarse || locked.has(input)) return source;
      const candidate = simplify(source, coarse);
      if (
        (accept && !accept(candidate)) ||
        points.some((p) => pointInGeometry(p, source) !== pointInGeometry(p, candidate))
      ) {
        locked.add(input);
        retain(source);
        changed = true;
        return source;
      }
      return candidate;
    });
  } while (changed);
  return result;
}

// Polygon subtraction can leave a kilometre-long fold only centimetres
// thick. Preserve all components and holes; trim only near-collinear tips
// of outer rings, including a tip at the first/last coordinate.
export function trimMergedFill(shape: MultiPolygon): MultiPolygon {
  const coordinates = shape.coordinates.map(([ring, ...holes]) => {
    const n = ring.length - 1;
    const kept = ring.slice(0, n).filter((tip, i) => {
      const a = ring[(i + n - 1) % n],
        b = ring[i + 1];
      const length = Math.hypot(tip[0] - a[0], tip[1] - a[1]);
      if (length < 0.0001 || Math.abs(turn(a, tip, b)) > length * 0.000001) return true;
      return !needle(a, tip, b);
    });
    return [kept.length >= 3 ? [...kept, kept[0]] : ring, ...holes];
  });
  return { type: "MultiPolygon", coordinates };
}
