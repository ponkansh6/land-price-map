import { pointInGeometry } from "./geometry.ts";
import type { Municipality } from "./municipalities.ts";

export function isTokyoWard(code: string): boolean {
  return code >= "13101" && code <= "13123";
}

/**
 * Stations whose representative point falls outside every simplified N03
 * polygon (boundary simplification), resolved from the official location.
 * Applied only when the polygon test finds no prefecture.
 */
export const STATION_LOCATION_EXCEPTIONS: Readonly<Record<string, string>> = {
  // 四ツ谷駅: 東京都新宿区四谷1丁目 (simplified N03 boundary misses the point)
  "003728": "13104",
  // 大井競馬場前駅: 東京都品川区八潮2丁目 (coastal point outside simplified N03)
  "004251": "13109",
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
 * Prefecture and Tokyo ward status of each station representative point, from the
 * simplified N03 municipalities. Throws listing every station that matches
 * no prefecture or several, so generation stops instead of guessing.
 */
export function resolveStationLocations(
  stations: StationLike[],
  municipalities: Municipality[],
  exceptions: Readonly<Record<string, string>> = STATION_LOCATION_EXCEPTIONS,
): Map<string, { prefecture: string; inTokyo23: boolean }> {
  const withBbox = municipalities.map((m) => ({ ...m, bbox: bboxOf(m.geometry) }));
  const result = new Map<string, { prefecture: string; inTokyo23: boolean }>();
  const unresolved: string[] = [];
  for (const station of stations) {
    const [lon, lat] = station.coordinates;
    const codes = new Set<string>();
    for (const muni of withBbox) {
      const [minX, minY, maxX, maxY] = muni.bbox;
      if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
      if (pointInGeometry(station.coordinates, muni.geometry)) codes.add(muni.code);
    }
    if (!codes.size && exceptions[station.stationId]) codes.add(exceptions[station.stationId]);
    const [code] = codes;
    if (
      code &&
      [...codes].every(
        (c) =>
          /^\d{5}$/.test(c) &&
          c.slice(0, 2) === code.slice(0, 2) &&
          isTokyoWard(c) === isTokyoWard(code),
      )
    ) {
      result.set(station.stationId, { prefecture: code.slice(0, 2), inTokyo23: isTokyoWard(code) });
    } else {
      unresolved.push(
        `${station.stationId} (${station.stationName}) [${lon}, ${lat}] codes=${[...codes].join(",") || "none"}`,
      );
    }
  }
  for (const [id, { prefecture: pref }] of result) {
    if (!/^(0[1-9]|[1-3][0-9]|4[0-7])$/.test(pref))
      throw new Error(`駅の都道府県コードが不正です: ${id} ${pref}`);
  }
  if (unresolved.length > 0)
    throw new Error(`駅の都道府県を判定できません:\n${unresolved.join("\n")}`);
  return result;
}
