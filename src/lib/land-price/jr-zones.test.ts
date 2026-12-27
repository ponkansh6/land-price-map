import { selectStations } from "./station-selection";
import { expect, test } from "vitest";
import type { LandPoint } from "./data";
import type { RankedStation } from "./jr-ranking";
import { buildZones, classifyDistance, nearestStation } from "./jr-zones";
import type { Municipality } from "./municipalities";

const METERS_PER_DEG_LAT = 111195;
function ranked(id: string, name: string, coordinates: [number, number], rank = 1): RankedStation {
  return {
    stationId: id,
    stationName: name,
    coordinates,
    rank,
    passengersPerDay: 10000,
    passengerYear: 2024,
  };
}
function point(
  id: string,
  code: string,
  price: number,
  coordinates: [number, number],
  source: "L01" | "L02" = "L01",
): LandPoint {
  return {
    id,
    code,
    address: id,
    price,
    coordinates,
    source,
    valuationDate: source === "L01" ? "2026-01-01" : "2026-07-01",
    ...(source === "L02" ? { commonFlag: 0 as const } : {}),
  };
}
function muni(code: string, name: string, ring: [number, number][]): Municipality {
  return { code, name, geometry: { type: "Polygon", coordinates: [ring] } };
}
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

test("1200mは圏内、1200.01mは圏外", () => {
  expect(classifyDistance(1200)).toBe("inside");
  expect(classifyDistance(1200.01)).toBe("outside");
  expect(classifyDistance(null)).toBe("outside");
});

test("駅圏外の地点は所在市区町村に割り当てられ、全件配信される", () => {
  const station = ranked("000001", "S駅", [139, 35]);
  const munis = [muni("00001", "A市", rect(138.9, 34.9, 139.1, 35.1))];
  const points = [
    point("L01:p1", "00001", 100000, [139, 35]),
    point("L01:p3", "00001", 20000, [139, 35 - 2000 / METERS_PER_DEG_LAT]),
  ];
  const result = buildZones([station], munis, points);
  expect(result.points.map((p) => [p.id, p.areaId])).toEqual([
    ["L01:p3", "outside:00001"],
    ["L01:p1", "station:000001"],
  ]);
  expect(result.stationCount).toBe(1);
  expect(result.outsideCount).toBe(1);
  expect(result.assignments.get("L01:p3")).toEqual({
    kind: "outside",
    areaId: "outside:00001",
    code: "00001",
  });
});

test("A/B/C例: 駅は行政界をまたぎ、圏外は市区町村ごとの中央値、0件はnull", () => {
  const s = ranked("000001", "S駅", [139, 35], 1);
  const t = ranked("000002", "T駅", [141, 38], 2);
  const munis = [
    muni("00001", "A市", rect(138.9, 34.9, 139.05, 35.1)),
    muni("00002", "B市", rect(139.05, 34.9, 139.2, 35.1)),
    muni("00003", "C市", rect(138.9, 35.1, 139.2, 35.3)),
  ];
  const far: [number, number] = [139, 35 - 3000 / METERS_PER_DEG_LAT];
  const points = [
    point("L01:p1", "00001", 100000, [139, 35]),
    point("L02:p2", "00002", 300000, [139.001, 35], "L02"),
    point("L01:p3", "00001", 20000, far),
    point("L02:p4", "00001", 40000, [139.002, far[1]], "L02"),
    point("L02:p5", "00002", 90000, [139.1, far[1]], "L02"),
    point("L01:p6", "00003", 200000, [138.999, 35]),
  ];
  const result = buildZones([s, t], munis, points);
  const byId = new Map(result.areas.map((f) => [f.properties.areaId, f.properties]));
  expect(result.areas.map((f) => f.properties.areaId)).toEqual([
    "station:000001",
    "station:000002",
    "outside:00001",
    "outside:00002",
    "outside:00003",
  ]);
  expect(byId.get("station:000001")).toMatchObject({
    kind: "station",
    count: 3,
    median: 200000,
    l01Count: 2,
    l02Count: 1,
  });
  expect(byId.get("station:000002")).toMatchObject({ count: 0, median: null });
  expect(byId.get("outside:00001")).toMatchObject({
    kind: "outside",
    code: "00001",
    name: "A市",
    count: 2,
    median: 30000,
    l01Count: 1,
    l02Count: 1,
  });
  expect(byId.get("outside:00002")).toMatchObject({ count: 1, median: 90000 });
  expect(byId.get("outside:00003")).toMatchObject({ count: 0, median: null });
  expect(result.points).toHaveLength(6);
  expect(new Set(result.points.map((p) => p.id)).size).toBe(6);
});

test("駅を追加すると既存地点の割当が変わる", () => {
  const a = ranked("000001", "A駅", [139, 35], 1);
  const b = ranked("000002", "B駅", [139.02, 35], 2);
  const munis = [muni("00001", "A市", rect(138.9, 34.9, 139.1, 35.1))];
  const p = point("L01:p", "00001", 10000, [139.015, 35]);
  expect(buildZones([a], munis, [p]).points[0]?.areaId).toBe("outside:00001");
  expect(buildZones([a, b], munis, [p]).points[0]?.areaId).toBe("station:000002");
});

test("重複圏は距離優先、等距離なら駅ID順", () => {
  const a = ranked("000002", "B駅", [139.01, 35], 2);
  const b = ranked("000001", "A駅", [138.99, 35], 1);
  expect(nearestStation([139, 35], [a, b])?.stationId).toBe("000001");
  expect(nearestStation([139.005, 35], [a, b])?.stationId).toBe("000002");
});

test("未知の市区町村コードの圏外地点は失敗する", () => {
  const station = ranked("000001", "S駅", [139, 35]);
  const p = point("L01:p", "99999", 10000, [140, 36]);
  expect(() => buildZones([station], [], [p])).toThrow("99999");
});

test("駅座標が完全一致したら両IDを出して失敗する", () => {
  const a = ranked("000001", "A駅", [139, 35], 1);
  const b = ranked("000002", "B駅", [139, 35], 2);
  expect(() => buildZones([a, b], [], [])).toThrow(/000001/);
  expect(() => buildZones([a, b], [], [])).toThrow(/000002/);
});

test("広域: 距離境界と除外駅", () => {
  expect(classifyDistance(1200, true)).toBe("inside");
  expect(classifyDistance(1200.01, true)).toBe("wide");
  expect(classifyDistance(3600, true)).toBe("wide");
  expect(classifyDistance(4800, true)).toBe("wide");
  expect(classifyDistance(4800.01, true)).toBe("outside");
  expect(classifyDistance(1200.01, false)).toBe("outside");
  expect(classifyDistance(2000, false)).toBe("outside");
});

test("広域: 内側優先、除外駅の近傍でも対象駅の広域に入る", () => {
  const a = ranked("000001", "A駅", [139, 35], 1); // wide-eligible
  const b = ranked("000002", "B駅", [139, 35 + 3000 / METERS_PER_DEG_LAT], 2); // excluded
  const munis = [muni("11001", "埼玉市", rect(138.9, 34.9, 139.1, 35.1))];
  const nearB: [number, number] = [139, 35 + 2000 / METERS_PER_DEG_LAT]; // A 2km, B 1km
  const between: [number, number] = [139, 35 + 1500 / METERS_PER_DEG_LAT]; // A 1.5km, B 1.5km
  const result = buildZones(
    [a, b],
    munis,
    [point("L01:p1", "11001", 100000, nearB), point("L01:p2", "11001", 50000, between)],
    new Set(["000001"]),
  );
  const byPoint = new Map(result.points.map((p) => [p.id, p.areaId]));
  expect(byPoint.get("L01:p1")).toBe("station:000002");
  expect(byPoint.get("L01:p2")).toBe("wide:000001");
  expect(result.wideCount).toBe(1);
  expect(result.areas.some((f) => f.properties.areaId === "wide:000002")).toBe(false);
});

test("広域: 単独駅の中央値・件数と除外時の対照", () => {
  const s = ranked("000001", "S駅", [139, 35], 1);
  const munis = [muni("11001", "A市", rect(138.9, 34.9, 139.1, 35.1))];
  const at = (m: number): [number, number] => [139, 35 - m / METERS_PER_DEG_LAT];
  const points = [
    point("L01:p1", "11001", 900000, at(500)),
    point("L01:p2", "11001", 100000, at(1500)),
    point("L02:p3", "11001", 300000, at(3000), "L02"),
    point("L01:p4", "11001", 700000, at(4000)),
    point("L01:p5", "11001", 800000, at(4900)),
  ];
  const wide = buildZones([s], munis, points, new Set(["000001"]));
  const byId = new Map(wide.areas.map((f) => [f.properties.areaId, f.properties]));
  expect(byId.get("station:000001")).toMatchObject({ count: 1, median: 900000 });
  expect(byId.get("wide:000001")).toMatchObject({
    kind: "wide",
    count: 3,
    median: 300000,
    l01Count: 2,
    l02Count: 1,
    tradeCount: 0,
  });
  expect(byId.get("outside:11001")).toMatchObject({ count: 1, median: 800000 });
  expect(wide.stationCount + wide.wideCount + wide.outsideCount).toBe(5);
  const excluded = buildZones([s], munis, points, new Set());
  const byId2 = new Map(excluded.areas.map((f) => [f.properties.areaId, f.properties]));
  expect(byId2.has("wide:000001")).toBe(false);
  expect(byId2.get("outside:11001")).toMatchObject({ count: 4, median: 500000 });
});

test("広域: 面は内側をくり抜き、圏外は両方をくり抜く", () => {
  const s = ranked("000001", "S駅", [139, 35], 1);
  const munis = [muni("11001", "A市", rect(138.9, 34.9, 139.1, 35.1))];
  const result = buildZones([s], munis, [], new Set(["000001"]));
  const wide = result.areas.find((f) => f.properties.kind === "wide")!;
  const polys =
    wide.geometry.type === "Polygon" ? [wide.geometry.coordinates] : wide.geometry.coordinates;
  expect(polys.some((poly) => poly.length > 1)).toBe(true); // hole for the inner zone
  expect(wide.properties).toMatchObject({ count: 0, median: null });
  const outside = result.areas.find((f) => f.properties.kind === "outside")!;
  expect(outside.geometry.type).toBe("MultiPolygon");
});

test("区市境を越えて最寄り駅の広域に割り当て、15分圏を優先する", () => {
  const municipalities = [
    muni("13202", "市", rect(139.4, 35.4, 139.52, 35.6)),
    muni("13104", "区", rect(139.52, 35.4, 139.7, 35.6)),
  ];
  const selected = selectStations({
    jrRanked: [ranked("A", "市", [139.5, 35.5]), ranked("B", "区", [139.56, 35.5], 2)],
    thresholdRank: 2,
    jrStationIds: new Set(["A", "B"]),
    nonJrStations: [],
    nonJrTotals: [],
    municipalities,
  });
  const zones = buildZones(
    selected.stations,
    municipalities,
    [139.525, 139.55, 139.59].map((x, i) => point(String(i), "13104", 100 + i, [x, 35.5])),
    selected.wideIds,
  );
  expect(["0", "1", "2"].map((id) => zones.assignments.get(id)?.areaId)).toEqual([
    "wide:A",
    "station:B",
    "wide:B",
  ]);
  expect(zones.areas.filter((a) => a.properties.kind === "wide").map((a) => a.properties)).toEqual([
    expect.objectContaining({ stationId: "A", count: 1, median: 100 }),
    expect.objectContaining({ stationId: "B", count: 1, median: 102 }),
  ]);
});

test("新JR駅の追加で旧非JR駅が外れ、地点が再配分される（計画12 §5.1）", () => {
  const municipalities = [muni("12101", "千葉", rect(138, 34, 142, 37))];
  const points = [
    point("p1", "12101", 100000, [140, 35.505]),
    point("p2", "12101", 200000, [140, 35.55]),
    point("p3", "12101", 300000, [139, 34.5]),
  ];
  const jrA = { ...ranked("000001", "A", [141, 36]), passengersPerDay: 10000 };
  const nonJr = {
    jrStationIds: new Set(["000001", "000002"]),
    nonJrTotals: [{ stationId: "900001", name: "X", passengers: 11000 }],
    nonJrStations: [
      { stationId: "900001", stationName: "X", coordinates: [140, 35.5] as [number, number] },
    ],
    municipalities,
  };
  const before = selectStations({ jrRanked: [jrA], thresholdRank: 1, ...nonJr });
  const zonesBefore = buildZones(before.stations, municipalities, points, before.wideIds);
  expect(zonesBefore.assignments.get("p1")?.areaId).toBe("station:900001");
  const jrN = { ...ranked("000002", "N", [140, 35.51], 2), passengersPerDay: 9000 };
  const after = selectStations({ jrRanked: [jrA, jrN], thresholdRank: 1, ...nonJr });
  expect(after.stations.map((s) => s.stationId)).not.toContain("900001");
  const zonesAfter = buildZones(after.stations, municipalities, points, after.wideIds);
  expect(zonesAfter.areas.some((a) => a.properties.areaId === "station:900001")).toBe(false);
  expect(zonesAfter.areas.some((a) => a.properties.areaId === "wide:900001")).toBe(false);
  expect(["p1", "p2", "p3"].map((id) => zonesAfter.assignments.get(id)?.areaId)).toEqual([
    "station:000002",
    "wide:000002",
    "outside:12101",
  ]);
  const byId = new Map(zonesAfter.areas.map((f) => [f.properties.areaId, f.properties]));
  expect(byId.get("station:000002")).toMatchObject({ count: 1, median: 100000 });
  expect(byId.get("wide:000002")).toMatchObject({ count: 1, median: 200000 });
  expect(byId.get("outside:12101")).toMatchObject({ count: 1, median: 300000 });
});
