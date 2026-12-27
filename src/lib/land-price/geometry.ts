import type { Polygon, MultiPolygon } from "geojson";
type UnknownRecord = Record<string, unknown>;
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

export function validPosition(p: unknown): boolean {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}

function validRing(ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validPosition)) return false;
  const last = ring[ring.length - 1];
  return last[0] === ring[0][0] && last[1] === ring[0][1];
}
export function validGeometry(geometry: unknown): geometry is Polygon | MultiPolygon {
  if (!isRecord(geometry) || !Array.isArray(geometry.coordinates)) return false;
  if (geometry.type === "Polygon")
    return geometry.coordinates.length > 0 && geometry.coordinates.every(validRing);
  if (geometry.type === "MultiPolygon")
    return (
      geometry.coordinates.length > 0 &&
      geometry.coordinates.every(
        (poly) => Array.isArray(poly) && poly.length > 0 && poly.every(validRing),
      )
    );
  return false;
}

function pointInRing(point: [number, number], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    )
      inside = !inside;
  }
  return inside;
}

/** Holes exclude, separate parts (exclaves) include. Boundary points may fall either way. */
export function pointInGeometry(
  point: [number, number],
  geometry: Polygon | MultiPolygon,
): boolean {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polys.some(
    (poly) =>
      pointInRing(point, poly[0]) && !poly.slice(1).some((hole) => pointInRing(point, hole)),
  );
}

export type Bounds = [number, number, number, number];
export function geometryBounds(geometry: Polygon | MultiPolygon): Bounds {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [x, y] of ring) {
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x);
        bounds[3] = Math.max(bounds[3], y);
      }
    }
  }
  return bounds;
}
