import { pointInGeometry } from "./geometry.ts";
import type { Municipality } from "./municipalities.ts";

/** Plan 06: no wide zone for stations in these prefectures. */
export const WIDE_EXCLUDED_PREFECTURES: ReadonlySet<string> = new Set([
  "12", // 千葉県
  "13", // 東京都
  "14", // 神奈川県
  "23", // 愛知県
  "26", // 京都府
  "27", // 大阪府
  "40", // 福岡県
]);

/**
 * Stations whose representative point falls outside every simplified N03
 * polygon (boundary simplification), resolved from the official location.
 * Applied only when the polygon test finds no prefecture.
 */
export const STATION_PREFECTURE_EXCEPTIONS: Readonly<Record<string, string>> = {
  // 四ツ谷駅: 東京都新宿区四谷1丁目 (simplified N03 boundary misses the point)
  "003728": "13",
};

type StationLike = { stationId: string; stationName: string; coordinates: [number, number] };

function bboxOf(geometry: Municipality["geometry"]): [number, number, number, number] {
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

/**
 * Prefecture (2-digit code) of each station representative point, from the
 * simplified N03 municipalities. Throws listing every station that matches
 * no prefecture or several, so generation stops instead of guessing.
 */
export function resolveStationPrefectures(
  stations: StationLike[],
  municipalities: Municipality[],
  exceptions: Readonly<Record<string, string>> = STATION_PREFECTURE_EXCEPTIONS,
): Map<string, string> {
  const withBbox = municipalities.map((m) => ({ ...m, bbox: bboxOf(m.geometry) }));
  const result = new Map<string, string>();
  const unresolved: string[] = [];
  for (const station of stations) {
    const [lon, lat] = station.coordinates;
    const prefs = new Set<string>();
    for (const muni of withBbox) {
      const [minX, minY, maxX, maxY] = muni.bbox;
      if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
      if (pointInGeometry(station.coordinates, muni.geometry)) prefs.add(muni.code.slice(0, 2));
    }
    if (prefs.size === 1) {
      result.set(station.stationId, [...prefs][0]);
    } else if (prefs.size === 0 && exceptions[station.stationId]) {
      result.set(station.stationId, exceptions[station.stationId]);
    } else {
      unresolved.push(
        `${station.stationId} (${station.stationName}) [${lon}, ${lat}] prefs=${[...prefs].join(",") || "none"}`,
      );
    }
  }
  for (const [id, pref] of result) {
    if (!/^(0[1-9]|[1-3][0-9]|4[0-7])$/.test(pref))
      throw new Error(`駅の都道府県コードが不正です: ${id} ${pref}`);
  }
  if (unresolved.length > 0)
    throw new Error(`駅の都道府県を判定できません:\n${unresolved.join("\n")}`);
  return result;
}

export function wideStationIds(prefectures: Map<string, string>): Set<string> {
  const ids = new Set<string>();
  for (const [stationId, pref] of prefectures)
    if (!WIDE_EXCLUDED_PREFECTURES.has(pref)) ids.add(stationId);
  return ids;
}
