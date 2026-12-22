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
