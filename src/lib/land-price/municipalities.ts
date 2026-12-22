import type { MultiPolygon, Polygon } from "geojson";
import polygonClipping from "polygon-clipping";

export type Municipality = {
  code: string;
  name: string;
  geometry: Polygon | MultiPolygon;
};

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function validRing(ring: unknown): boolean {
  return (
    Array.isArray(ring) &&
    ring.length >= 4 &&
    ring.every(
      (p) =>
        Array.isArray(p) &&
        p.length >= 2 &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        Math.abs(p[0]) <= 180 &&
        Math.abs(p[1]) <= 90,
    )
  );
}
function validGeometry(geometry: unknown): geometry is Polygon | MultiPolygon {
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

export function parseMunicipalities(input: unknown): Municipality[] {
  if (!isRecord(input) || input.type !== "FeatureCollection" || !Array.isArray(input.features)) {
    throw new Error("不正な行政区域データ: FeatureCollectionではない");
  }
  const byCode = new Map<string, Municipality>();
  for (const feature of input.features) {
    if (!isRecord(feature) || !isRecord(feature.properties)) {
      throw new Error("不正な行政区域データ: feature不正");
    }
    const p = feature.properties;
    const code = typeof p.N03_007 === "string" ? p.N03_007.trim() : "";
    if (!/^\d{5}$/.test(code)) {
      throw new Error(`市区町村コード欠落・不正: ${JSON.stringify(p.N03_007)}`);
    }
    if (byCode.has(code)) throw new Error(`市区町村コードが重複しています: ${code}`);
    if (!validGeometry(feature.geometry)) {
      throw new Error(`市区町村の形状が不正です: ${code}`);
    }
    const name = ["N03_001", "N03_003", "N03_004", "N03_005"]
      .map((key) => p[key])
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim())
      .join("");
    if (!name) throw new Error(`市区町村名がありません: ${code}`);
    byCode.set(code, { code, name, geometry: feature.geometry });
  }
  if (byCode.size === 0) throw new Error("行政区域データが空です");
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, "en"));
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
function intersects(a: BBox, b: BBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

export function cutMunicipalities(
  municipalities: Municipality[],
  stationFeatures: { stationId: string; geometry: Polygon }[],
): Municipality[] {
  const stations = stationFeatures.map((s) => ({ ...s, bbox: bboxOf(s.geometry) }));
  return municipalities.map((muni) => {
    const bbox = bboxOf(muni.geometry);
    const candidates = stations.filter((s) => intersects(bbox, s.bbox));
    if (candidates.length === 0) return muni;
    let result: MultiPolygon["coordinates"];
    try {
      result = polygonClipping.difference(
        muni.geometry.coordinates as never,
        ...candidates.map((s) => s.geometry.coordinates as never),
      ) as MultiPolygon["coordinates"];
    } catch (error) {
      throw new Error(
        `駅圏の切り抜きに失敗しました: ${muni.code} 候補駅=${candidates.map((s) => s.stationId).join(",")} ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!result || result.length === 0) {
      throw new Error(
        `駅圏の切り抜きで市区町村面が消失しました: ${muni.code} 候補駅=${candidates.map((s) => s.stationId).join(",")}`,
      );
    }
    return { ...muni, geometry: { type: "MultiPolygon", coordinates: result } };
  });
}
