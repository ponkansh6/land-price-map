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
