import { expect, test } from "vitest";
import { isAreasCollection, isPointsCollection } from "./collections";
import { SCHEMA_VERSION } from "./schema";

const area = {
  type: "Feature",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [139, 35],
        [139, 36],
        [140, 35],
        [139, 35],
      ],
    ],
  },
  properties: {
    kind: "outside",
    code: "01101",
    areaId: "outside:01101",
    name: "北海道札幌市中央区",
    count: 2,
    l01Count: 1,
    l02Count: 1,
    median: 30000,
    displayCount: 2,
    displayMedian: 30000,
    tradeCount: 0,
    tradeWindowQuarters: 0,
    tradeEnd: "",
    tradeAdjustment: "none",
  },
};
const areas = { type: "FeatureCollection", schemaVersion: SCHEMA_VERSION, features: [area] };
const points = {
  ...areas,
  features: ["L01", "L02"].map((source, i) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [139.1, 35.1] },
    properties: {
      kind: "outside",
      code: "01101",
      areaId: "outside:01101",
      address: "住所",
      id: source + ":1",
      source,
      valuationDate: i ? "2026-07-01" : "2026-01-01",
      price: i ? 40000 : 20000,
    },
  })),
};

test("件数が同じでも配信地点の中央値と区域の中央値が異なれば拒否する", () => {
  if (!isAreasCollection(areas)) throw new Error("区域の検証失敗");
  expect(isPointsCollection(points, areas.features)).toBe(true);
  const stale = structuredClone(points);
  stale.features[0].properties.price = 22000;
  expect(isPointsCollection(stale, areas.features)).toBe(false);
});

const stationArea = (props: Record<string, unknown>) => ({
  type: "FeatureCollection",
  schemaVersion: SCHEMA_VERSION,
  features: [
    {
      type: "Feature",
      geometry: area.geometry,
      properties: {
        kind: "station",
        areaId: "station:000001",
        stationId: "000001",
        stationName: "S",
        rank: 1,
        passengersPerDay: 1000,
        passengerYear: 2024,
        centerLon: 139.5,
        centerLat: 35.5,
        count: 0,
        l01Count: 0,
        l02Count: 0,
        median: null,
        displayCount: 3,
        displayMedian: 110000,
        tradeCount: 3,
        tradeWindowQuarters: 12,
        tradeEnd: "2026Q2",
        tradeAdjustment: "raw",
        ...props,
      },
    },
  ],
});

test("公的0地点+取引3件の補完駅を受け入れる", () => {
  expect(isAreasCollection(stationArea({}))).toBe(true);
});

test("取引数の矛盾・区域種別違反・旧版混在を拒否する", () => {
  expect(isAreasCollection(stationArea({ displayCount: 4 }))).toBe(false);
  expect(isAreasCollection(stationArea({ tradeCount: 2, displayCount: 2 }))).toBe(false);
  expect(
    isAreasCollection(stationArea({ count: 3, l01Count: 3, median: 100000, displayCount: 6 })),
  ).toBe(false);
  expect(isAreasCollection(stationArea({ tradeAdjustment: "none" }))).toBe(false);
  expect(isAreasCollection({ ...stationArea({}), schemaVersion: 5 })).toBe(false);
  const outside = structuredClone(areas);
  outside.features[0].properties.tradeCount = 1;
  expect(isAreasCollection(outside)).toBe(false);
});

const wideFeature = (props: Record<string, unknown>) => ({
  type: "Feature",
  geometry: {
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [139, 35],
          [139, 36],
          [140, 35],
          [139, 35],
        ],
        [
          [139.2, 35.2],
          [139.3, 35.2],
          [139.2, 35.3],
          [139.2, 35.2],
        ],
      ],
    ],
  },
  properties: {
    kind: "wide",
    areaId: "wide:000001",
    stationId: "000001",
    stationName: "S",
    rank: 1,
    passengersPerDay: 1000,
    passengerYear: 2024,
    centerLon: 139.5,
    centerLat: 35.5,
    count: 0,
    l01Count: 0,
    l02Count: 0,
    median: null,
    displayCount: 0,
    displayMedian: null,
    tradeCount: 0,
    tradeWindowQuarters: 0,
    tradeEnd: "",
    tradeAdjustment: "none",
    ...props,
  },
});

test("広域は親駅と一致すれば受け入れ、不一致・親なし・取引混入は拒否する", () => {
  const parent = stationArea({}).features[0];
  const collection = (features: unknown[]) => ({
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features,
  });
  expect(isAreasCollection(collection([parent, wideFeature({})]))).toBe(true);
  expect(isAreasCollection(collection([wideFeature({})]))).toBe(false);
  expect(isAreasCollection(collection([parent, wideFeature({ stationName: "X" })]))).toBe(false);
  expect(isAreasCollection(collection([parent, wideFeature({ rank: 2 })]))).toBe(false);
  expect(
    isAreasCollection(
      collection([
        parent,
        wideFeature({
          tradeCount: 3,
          displayCount: 3,
          displayMedian: 100000,
          tradeWindowQuarters: 12,
          tradeEnd: "2026Q2",
          tradeAdjustment: "raw",
        }),
      ]),
    ),
  ).toBe(false);
  expect(isAreasCollection(collection([parent, wideFeature({ areaId: "station:000001" })]))).toBe(
    false,
  );
});
