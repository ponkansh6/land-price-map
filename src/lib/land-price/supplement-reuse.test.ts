import { expect, test } from "vitest";
import { reuseUnaffectedSupplements } from "./supplement-reuse";
import type { AreaFeature, AssignedPoint } from "./jr-zones";
import type { PointFeature } from "./collections";

function stationArea(
  stationId: string,
  center: [number, number],
  over: Record<string, unknown> = {},
): AreaFeature {
  return {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    },
    properties: {
      kind: "station",
      areaId: "station:" + stationId,
      stationId,
      stationName: stationId,
      rank: 1,
      passengersPerDay: 10000,
      passengerYear: 2024,
      centerLon: center[0],
      centerLat: center[1],
      median: 100000,
      count: 1,
      l01Count: 1,
      l02Count: 0,
      displayCount: 1,
      displayMedian: 100000,
      tradeCount: 0,
      tradeWindowQuarters: 0,
      tradeEnd: "",
      tradeAdjustment: "none",
      ...over,
    },
  } as AreaFeature;
}
const supplemented = (stationId: string, center: [number, number], over = {}) =>
  stationArea(stationId, center, {
    displayCount: 4,
    displayMedian: 90000,
    tradeCount: 3,
    tradeWindowQuarters: 12,
    tradeEnd: "2026Q2",
    tradeAdjustment: "raw",
    ...over,
  });
function oldPoint(id: string, areaId: string, price = 100000): PointFeature {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [140, 35] },
    properties: {
      id,
      code: "12101",
      address: "x",
      price,
      source: "L01",
      valuationDate: "2026-01-01",
      kind: "station",
      areaId,
      stationId: areaId.slice(8),
      stationName: areaId.slice(8),
    },
  } as PointFeature;
}
function newPoint(id: string, areaId: string, price = 100000): AssignedPoint {
  return {
    id,
    code: "12101",
    address: "x",
    price,
    coordinates: [140, 35],
    source: "L01",
    valuationDate: "2026-01-01",
    kind: "station",
    areaId,
    stationId: areaId.slice(8),
    stationName: areaId.slice(8),
  };
}
const display = (a: AreaFeature) =>
  a.properties.kind === "station" ? a.properties.displayMedian : null;

test("順位だけ変わった補完駅は引き継ぐ", () => {
  const oldAreas = [supplemented("000001", [140, 35])];
  const newAreas = [stationArea("000001", [140, 35], { rank: 9 })];
  const result = reuseUnaffectedSupplements({
    oldAreas,
    oldPoints: [oldPoint("p1", "station:000001")],
    newAreas,
    newPoints: [newPoint("p1", "station:000001")],
  });
  expect(result.reusedStationIds).toEqual(["000001"]);
  expect(display(newAreas[0])).toBe(90000);
  expect(newAreas[0].properties.tradeCount).toBe(3);
});
test("追加駅・削除駅の中心から2400m以内は引き継がない、境界の直外は引き継ぐ", () => {
  // 0.0215 deg lat is about 2390m; 0.0217 deg is about 2410m
  for (const [dLat, reused] of [
    [0.0215, false],
    [0.0217, true],
  ] as const) {
    const oldAreas = [supplemented("000001", [140, 35])];
    const newAreas = [stationArea("000001", [140, 35]), stationArea("000002", [140, 35 + dLat])];
    const result = reuseUnaffectedSupplements({
      oldAreas,
      oldPoints: [oldPoint("p1", "station:000001")],
      newAreas,
      newPoints: [newPoint("p1", "station:000001")],
    });
    expect(result.reusedStationIds).toEqual(reused ? ["000001"] : []);
    expect(result.addedStationIds).toEqual(["000002"]);
  }
  const oldAreas = [supplemented("000001", [140, 35]), supplemented("000002", [140, 35.01])];
  const newAreas = [stationArea("000001", [140, 35])];
  const result = reuseUnaffectedSupplements({
    oldAreas,
    oldPoints: [oldPoint("p1", "station:000001"), oldPoint("p2", "station:000002")],
    newAreas,
    newPoints: [newPoint("p1", "station:000001"), newPoint("p2", "station:000001")],
  });
  expect(result.deletedStationIds).toEqual(["000002"]);
  expect(result.reusedStationIds).toEqual([]);
});
test("件数・中央値が同じでも地点IDが違えば引き継がない", () => {
  const oldAreas = [supplemented("000001", [140, 35])];
  const newAreas = [stationArea("000001", [140, 35])];
  const result = reuseUnaffectedSupplements({
    oldAreas,
    oldPoints: [oldPoint("p1", "station:000001"), oldPoint("p2", "outside:12101")],
    newAreas,
    newPoints: [newPoint("p2", "station:000001"), newPoint("p1", "outside:12101")],
  });
  expect(result.reusedStationIds).toEqual([]);
  expect(display(newAreas[0])).toBe(100000);
});
test("公的地点原本の差異・代表点変更は停止する", () => {
  const oldAreas = [supplemented("000001", [140, 35])];
  expect(() =>
    reuseUnaffectedSupplements({
      oldAreas,
      oldPoints: [oldPoint("p1", "station:000001", 100000)],
      newAreas: [stationArea("000001", [140, 35])],
      newPoints: [newPoint("p1", "station:000001", 110000)],
    }),
  ).toThrow();
  expect(() =>
    reuseUnaffectedSupplements({
      oldAreas,
      oldPoints: [oldPoint("p1", "station:000001")],
      newAreas: [stationArea("000001", [140.001, 35])],
      newPoints: [newPoint("p1", "station:000001")],
    }),
  ).toThrow();
});
