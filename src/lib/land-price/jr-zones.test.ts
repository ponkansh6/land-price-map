import { expect, test } from "vitest";
import type { LandPoint } from "./data";
import type { RankedStation } from "./jr-ranking";
import { buildStationZones, classifyDistance, nearestStation } from "./jr-zones";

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
function insideRing(ring: number[][], [x, y]: [number, number]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

test("1200mは圏内、1200.01mは圏外", () => {
  expect(classifyDistance(1200)).toBe("inside");
  expect(classifyDistance(1200.01)).toBe("outside");
  expect(classifyDistance(null)).toBe("outside");
});

test("対象駅だけに割り当て、圏外地点は配信しない", () => {
  const target = ranked("000001", "対象", [139, 35 + 900 / METERS_PER_DEG_LAT]);
  const points = [
    point("L01:a", "00001", 10000, [139, 35]),
    point("L01:b", "00001", 20000, [139, 35 - 2000 / METERS_PER_DEG_LAT]),
  ];
  const result = buildStationZones([target], points);
  expect(result.points.map((p) => p.id)).toEqual(["L01:a"]);
  expect(result.outsideCount).toBe(1);
  expect(result.areas[0]?.properties.count).toBe(1);
});

test("重複圏は距離優先、等距離なら駅ID順", () => {
  const a = ranked("000002", "B駅", [139.01, 35], 2);
  const b = ranked("000001", "A駅", [138.99, 35], 1);
  const mid = point("L01:mid", "00001", 10000, [139, 35]);
  expect(buildStationZones([a, b], [mid]).points[0]?.stationId).toBe("000001");
  const nearB = point("L01:near", "00001", 10000, [139.005, 35]);
  expect(buildStationZones([a, b], [nearB]).points[0]?.stationId).toBe("000002");
  expect(nearestStation([139, 35], [a, b])?.stationId).toBe("000001");
});

test("行政界をまたいでも駅ごとに1面・1中央値、内訳を数える", () => {
  const station = ranked("000001", "池袋", [139, 35]);
  const points = [
    point("L01:a", "00001", 10000, [139, 35]),
    point("L02:b", "00001", 20000, [139.001, 35], "L02"),
    point("L01:c", "00002", 90000, [138.999, 35]),
  ];
  const result = buildStationZones([station], points);
  expect(result.areas).toHaveLength(1);
  expect(result.areas[0]?.properties).toMatchObject({
    stationId: "000001",
    stationName: "池袋",
    rank: 1,
    passengersPerDay: 10000,
    passengerYear: 2024,
    centerLon: 139,
    centerLat: 35,
    median: 20000,
    count: 3,
    l01Count: 2,
    l02Count: 1,
  });
});

test("偶数件の中央値は中央2値の平均、0件駅はnullで面が残る", () => {
  const a = ranked("000001", "A駅", [139, 35], 1);
  const empty = ranked("000002", "空駅", [140, 36], 2);
  const points = [
    point("L01:a", "00001", 20000, [139, 35]),
    point("L01:b", "00001", 90000, [139.001, 35]),
  ];
  const result = buildStationZones([a, empty], points);
  expect(result.areas.map((f) => f.properties.stationId)).toEqual(["000001", "000002"]);
  expect(result.areas[0]?.properties.median).toBe(55000);
  expect(result.areas[1]?.properties).toMatchObject({
    median: null,
    count: 0,
    l01Count: 0,
    l02Count: 0,
  });
});

test("面は閉じたリングで駅中心を含み、重複圏の検査点は片側だけに入る", () => {
  const a = ranked("000001", "A駅", [139, 35], 1);
  const b = ranked("000002", "B駅", [139.01, 35], 2);
  const isolated = ranked("000003", "孤立駅", [141, 38], 3);
  const result = buildStationZones([a, b, isolated], []);
  for (const feature of result.areas) {
    expect(feature.geometry.type).toBe("Polygon");
    const ring = feature.geometry.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(ring.length).toBeGreaterThan(3);
  }
  const ringA = result.areas[0].geometry.coordinates[0];
  const ringB = result.areas[1].geometry.coordinates[0];
  expect(insideRing(ringA, [139, 35])).toBe(true);
  expect(insideRing(ringB, [139.01, 35])).toBe(true);
  const probe: [number, number] = [139.004, 35];
  expect([insideRing(ringA, probe), insideRing(ringB, probe)].filter(Boolean)).toHaveLength(1);
});

test("駅座標が完全一致したら両IDを出して失敗する", () => {
  const a = ranked("000001", "A駅", [139, 35], 1);
  const b = ranked("000002", "B駅", [139, 35], 2);
  expect(() => buildStationZones([a, b], [])).toThrow(/000001/);
  expect(() => buildStationZones([a, b], [])).toThrow(/000002/);
});
