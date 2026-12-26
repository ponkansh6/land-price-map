import { services } from "./railway-services.ts";
import { railClasses, type RailClass } from "./railway-format.ts";
import { distance } from "@turf/distance";
import { validRailLine } from "./railway-format.ts";
// N02-25 names matched to https://www.jametro.or.jp/subway/japan/ (2026-12-25).
// 北総線 and 常磐新線 are intentionally retained.
const subway: Record<string, string[]> = {
  横浜高速鉄道: ["みなとみらい21線"],
  横浜市: ["1号線", "3号線", "4号線"],
  京都市: ["東西線", "烏丸線"],
  広島高速交通: ["広島新交通1号線"],
  埼玉高速鉄道: ["埼玉高速鉄道線"],
  札幌市: ["南北線", "東西線", "東豊線"],
  神戸市: ["北神線", "山手線", "海岸線", "西神延伸線", "西神線"],
  仙台市: ["南北線", "東西線"],
  大阪市高速電気軌道: [
    "1号線(御堂筋線)",
    "2号線(谷町線)",
    "3号線(四つ橋線)",
    "4号線(中央線)",
    "5号線(千日前線)",
    "6号線(堺筋線)",
    "7号線(長堀鶴見緑地線)",
    "8号線(今里筋線)",
    "南港ポートタウン線",
  ],
  東京地下鉄: [
    "11号線半蔵門線",
    "13号線副都心線",
    "2号線日比谷線",
    "3号線銀座線",
    "4号線丸ノ内線",
    "4号線丸ノ内線分岐線",
    "5号線東西線",
    "7号線南北線",
    "8号線有楽町線",
    "9号線千代田線",
  ],
  東京都: ["10号線新宿線", "12号線大江戸線", "1号線浅草線", "6号線三田線"],
  東京臨海高速鉄道: ["臨海副都心線"],
  東葉高速鉄道: ["東葉高速線"],
  福岡市: ["1号線(空港線)", "2号線(箱崎線)", "3号線(七隈線)"],
  名古屋市: [
    "1号線東山線",
    "2号線名城線",
    "2号線名港線",
    "3号線鶴舞線",
    "4号線名城線",
    "6号線桜通線",
    "上飯田線",
  ],
};
type Row = { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } };
function route(row: Row) {
  const p = row.properties;
  const parts = [p.N02_001, p.N02_002, p.N02_003, p.N02_004];
  if (!parts.every((x) => typeof x === "string" && x.trim()))
    throw new Error("路線キー不正 " + JSON.stringify(parts));
  return JSON.stringify(parts);
}
function canonical(line: number[][]) {
  return [JSON.stringify(line), JSON.stringify([...line].reverse())].sort()[0];
}
export const longEnough = (meters: number) => meters >= 20000;

/**
 * Station-group IDs served by a drawn non-JR route (plan 12): N02_002 is
 * 3/4/5 and the N02_001-004 route key is in the fixed services set.
 * Station-name or route-name-only matches do not count.
 */
export function drawnStationIds(stations: Row[]): Set<string> {
  const ids = new Set<string>();
  for (const row of stations) {
    if (!["3", "4", "5"].includes(row.properties.N02_002)) continue;
    if (!services.has(route(row))) continue;
    ids.add(String(row.properties.N02_005g).padStart(6, "0"));
  }
  return ids;
}

export function selectRailways(
  ids: string[],
  stations: Row[],
  sections: Row[],
  fixedRouteKeys?: ReadonlySet<string>,
) {
  const missing = new Set(ids),
    selected = new Set(ids);
  const routes = new Map<string, Set<string>>();
  if (fixedRouteKeys) for (const key of fixedRouteKeys) routes.set(key, new Set());
  for (const row of stations) {
    const id = String(row.properties.N02_005g).padStart(6, "0");
    if (selected.has(id)) {
      missing.delete(id);
      if (!fixedRouteKeys) routes.set(route(row), new Set());
    }
  }
  if (missing.size) throw new Error("駅未照合 " + [...missing]);
  for (const row of sections) {
    const key = route(row),
      group = routes.get(key);
    if (!group) continue;
    const { type, coordinates } = row.geometry;
    if (type !== "LineString" || !validRailLine(coordinates)) throw new Error("鉄道線不正 " + key);
    group.add(canonical(coordinates));
  }
  const output = new Map<string, RailClass>(),
    audit = [];
  for (const [key, group] of routes) {
    if (!group.size) throw new Error("区間なし " + key);
    const [, , name, operator] = JSON.parse(key);
    const lines: number[][][] = [...group].sort().map((s) => JSON.parse(s));
    let meters = 0;
    for (const line of lines)
      for (let i = 1; i < line.length; i++)
        meters += distance(line[i - 1], line[i], { units: "meters" });
    const reason = subway[operator]?.includes(name)
      ? "subway"
      : longEnough(meters)
        ? "included"
        : "short";
    const railClass = services.get(key);
    audit.push({ key, meters, reason, railClass });
    if (reason !== "included") continue;
    for (const line of lines) {
      const rounded = line
        .map((p) => p.map((x) => Number(x.toFixed(5))))
        .filter((p, i, a) => !i || String(p) !== String(a[i - 1]));
      if (!validRailLine(rounded)) throw new Error("丸め後の縮退 " + key);
      if (!railClass) throw Error("未分類 " + key);
      const id = canonical(rounded),
        old = output.get(id);
      if (!old || railClasses.indexOf(old) < railClasses.indexOf(railClass))
        output.set(id, railClass);
    }
  }
  if (fixedRouteKeys) {
    const included = audit.filter((r) => r.reason === "included").map((r) => r.key);
    const missingKeys = [...fixedRouteKeys].filter((k) => !included.includes(k));
    const extraKeys = included.filter((k) => !fixedRouteKeys.has(k));
    if (missingKeys.length || extraKeys.length)
      throw new Error(`描画路線が固定集合と一致しません: 欠落${missingKeys} 余分${extraKeys}`);
  }
  if (!output.size) throw new Error("対象鉄道なし");
  const keys = [...output.keys()].sort();
  return {
    classes: keys.map((k) => output.get(k)!),
    lines: keys.map((s): number[][] => JSON.parse(s)),
    audit,
  };
}

// Douglas–Peucker in a local metric plane, preserving section endpoints.
export function simplifyRail(line: number[][]) {
  const scale = 111195 * Math.cos(((line[0][1] + line.at(-1)![1]) * Math.PI) / 360);
  const points = line.map(([x, y]) => [x * scale, y * 111195]);
  const kept = [line[0]];
  function visit(start: number, end: number) {
    const [x, y] = points[start],
      dx = points[end][0] - x,
      dy = points[end][1] - y;
    let max = 5,
      split = -1;
    for (let i = start + 1; i < end; i++) {
      const u = points[i][0] - x,
        v = points[i][1] - y;
      const t = Math.min(1, Math.max(0, (dx * u + dy * v) / (dx * dx + dy * dy || 1)));
      const offset = Math.hypot(u - t * dx, v - t * dy);
      if (offset > max) {
        max = offset;
        split = i;
      }
    }
    if (split < 0) kept.push(line[end]);
    else {
      visit(start, split);
      visit(split, end);
    }
  }
  visit(0, line.length - 1);
  return validRailLine(kept) ? kept : line;
}
