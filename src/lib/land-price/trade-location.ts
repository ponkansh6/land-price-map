import { normalizeText, parseCsv } from "./csv.ts";
import { nearestStation } from "./jr-zones.ts";
import type { Trade } from "./trades.ts";

/** Plan 05 §4: approximate trade location from MLIT address reference points. */
export type AddressPoint = { code: string; name: string; coordinates: [number, number] };

export function parseIsjCsv(text: string): AddressPoint[] {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("位置参照情報CSVが空です");
  const header = rows[0].map(normalizeText);
  const idx = (name: string) => {
    const i = header.indexOf(normalizeText(name));
    if (i < 0) throw new Error(`位置参照情報CSVに必須列がありません: ${name}`);
    return i;
  };
  const codeI = idx("市区町村コード");
  const nameI = idx("大字町丁目名");
  const latI = idx("緯度");
  const lonI = idx("経度");
  const points: AddressPoint[] = [];
  for (const row of rows.slice(1)) {
    const code = normalizeText(row[codeI] ?? "");
    const name = normalizeText(row[nameI] ?? "");
    const lat = Number(row[latI]);
    const lon = Number(row[lonI]);
    if (!/^\d{5}$/.test(code) || !name) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lon < 122 || lon > 154 || lat < 20 || lat > 46) continue;
    points.push({ code, name, coordinates: [lon, lat] });
  }
  return points;
}

const CHOME_SUFFIX = /(?:[一二三四五六七八九十]+|\d+)丁目$/;

export type AddressIndex = {
  exact: Map<string, [number, number][]>;
  /** code + town name without chome suffix -> representative points */
  town: Map<string, [number, number][]>;
};

function pushUnique(map: Map<string, [number, number][]>, key: string, c: [number, number]) {
  const list = map.get(key) ?? [];
  if (!list.some(([lon, lat]) => lon === c[0] && lat === c[1])) list.push(c);
  map.set(key, list);
}

export function buildAddressIndex(points: AddressPoint[]): AddressIndex {
  const exact = new Map<string, [number, number][]>();
  const town = new Map<string, [number, number][]>();
  for (const p of points) {
    pushUnique(exact, `${p.code}\0${p.name}`, p.coordinates);
    const stripped = p.name.replace(CHOME_SUFFIX, "");
    if (stripped !== p.name && stripped) pushUnique(town, `${p.code}\0${stripped}`, p.coordinates);
  }
  return { exact, town };
}

/**
 * Exact representative point first. A district without a chome suffix is
 * approximated by the mean of that town's chome representative points.
 * Ambiguous exact matches and unknown districts stay unassigned.
 */
export function resolveDistrict(
  index: AddressIndex,
  code: string,
  district: string,
): [number, number] | null {
  const name = normalizeText(district);
  const exact = index.exact.get(`${code}\0${name}`);
  if (exact) return exact.length === 1 ? exact[0] : null;
  if (CHOME_SUFFIX.test(name)) return null;
  const townPoints = index.town.get(`${code}\0${name}`);
  if (!townPoints || townPoints.length === 0) return null;
  const lon = townPoints.reduce((a, c) => a + c[0], 0) / townPoints.length;
  const lat = townPoints.reduce((a, c) => a + c[1], 0) / townPoints.length;
  return [lon, lat];
}

export type AssignedTrade = Trade & { stationId: string; townKey: string };

export function assignTrades(
  trades: Trade[],
  index: AddressIndex,
  stations: { stationId: string; stationName: string; coordinates: [number, number] }[],
): {
  assigned: AssignedTrade[];
  unassignedByPrefecture: Record<string, number>;
  outsideZone: number;
} {
  const cache = new Map<string, string | null>();
  const assigned: AssignedTrade[] = [];
  const unassignedByPrefecture: Record<string, number> = {};
  let outsideZone = 0;
  for (const trade of trades) {
    const townKey = `${trade.code}:${trade.district}`;
    let stationId = cache.get(townKey);
    if (stationId === undefined) {
      const coords = resolveDistrict(index, trade.code, trade.district);
      if (!coords) stationId = null;
      else stationId = nearestStation(coords, stations)?.stationId ?? "";
      cache.set(townKey, stationId);
    }
    if (stationId === null) {
      const pref = trade.code.slice(0, 2);
      unassignedByPrefecture[pref] = (unassignedByPrefecture[pref] ?? 0) + 1;
    } else if (stationId === "") {
      outsideZone++;
    } else {
      assigned.push({ ...trade, stationId, townKey });
    }
  }
  return { assigned, unassignedByPrefecture, outsideZone };
}
