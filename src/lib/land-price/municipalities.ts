import { isRecord, validGeometry } from "./geometry.ts";
import type { MultiPolygon, Polygon } from "geojson";
import polygonClipping from "polygon-clipping";

export type Municipality = {
  code: string;
  name: string;
  geometry: Polygon | MultiPolygon;
};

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

/**
 * Snap coordinates to a ~1cm grid and drop degenerate rings. Display
 * geometry is approximate; used only to retry a failed clipping.
 */
export function snapMultiPolygon(
  coordinates: MultiPolygon["coordinates"],
  factor = 1e7,
): MultiPolygon["coordinates"] {
  const snap = (value: number) => Math.round(value * factor) / factor;
  const cleanRing = (ring: number[][]): number[][] | null => {
    const out: number[][] = [];
    for (const [x, y] of ring) {
      const point = [snap(x), snap(y)];
      const last = out[out.length - 1];
      if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
    }
    if (out.length > 1) {
      const first = out[0];
      const last = out[out.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) out.push([...first]);
    }
    return out.length >= 4 ? out : null;
  };
  const result: MultiPolygon["coordinates"] = [];
  for (const polygon of coordinates) {
    const rings = polygon.map(cleanRing).filter((r): r is number[][] => r !== null);
    if (rings.length > 0 && polygon[0] && cleanRing(polygon[0])) result.push(rings);
  }
  return result;
}

export function cutMunicipalities(
  municipalities: Municipality[],
  cutters: { areaId: string; geometry: Polygon | MultiPolygon }[],
  canOmit: ReadonlySet<string> = new Set(),
): { kept: Municipality[]; omitted: string[] } {
  const shapes = cutters.map((c) => ({ ...c, bbox: bboxOf(c.geometry) }));
  const kept: Municipality[] = [];
  const omitted: string[] = [];
  for (const muni of municipalities) {
    const bbox = bboxOf(muni.geometry);
    const candidates = shapes.filter((c) => intersects(bbox, c.bbox));
    if (candidates.length === 0) {
      kept.push(muni);
      continue;
    }
    let result: MultiPolygon["coordinates"];
    const cutAll = (factor: number | null): MultiPolygon["coordinates"] => {
      // Sequential differences: one multi-cutter call hits sweep-line
      // failures on the many-vertex wide-zone shapes.
      let current = (
        muni.geometry.type === "Polygon" ? [muni.geometry.coordinates] : muni.geometry.coordinates
      ) as MultiPolygon["coordinates"];
      if (factor) current = snapMultiPolygon(current, factor);
      for (const c of candidates) {
        if (current.length === 0) break;
        const cutter =
          c.geometry.type === "Polygon" ? [c.geometry.coordinates] : c.geometry.coordinates;
        current = polygonClipping.difference(
          current as never,
          (factor
            ? snapMultiPolygon(cutter as MultiPolygon["coordinates"], factor)
            : cutter) as never,
        ) as MultiPolygon["coordinates"];
        if (factor) current = snapMultiPolygon(current, factor);
      }
      return current;
    };
    try {
      // Dense areas can hit sweep-line failures; retry on coarser grids
      // (display geometry is approximate, ~1m at the last step).
      let lastError: unknown;
      result = [];
      for (const factor of [null, 1e7, 1e6, 1e5] as const) {
        try {
          result = cutAll(factor);
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (lastError) throw lastError;
    } catch (error) {
      throw new Error(
        `駅圏の切り抜きに失敗しました: ${muni.code} 候補=${candidates.map((c) => c.areaId).join(",")} ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!result || result.length === 0) {
      if (canOmit.has(muni.code)) {
        omitted.push(muni.code);
        continue;
      }
      throw new Error(
        `駅圏の切り抜きで市区町村面が消失しました: ${muni.code} 候補=${candidates.map((c) => c.areaId).join(",")}`,
      );
    }
    kept.push({ ...muni, geometry: { type: "MultiPolygon", coordinates: result } });
  }
  return { kept, omitted };
}
