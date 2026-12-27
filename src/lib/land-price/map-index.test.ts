import { expect, test } from "vitest";
import { buildPointIndex } from "./map-index";
import type { PointFeature } from "./collections";
test("区域内で価格降順、同額はID順にし、配信順を変えない", () => {
  const point = (id: string, price: number, areaId = "A"): PointFeature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [139, 35] },
    properties: {
      kind: "outside",
      id,
      price,
      areaId,
      code: "01101",
      address: "住所",
      source: "L01",
      valuationDate: "2026-01-01",
    },
  });
  const points = [point("b", 100), point("d", 300, "B"), point("a", 100), point("c", 200)];
  const index = buildPointIndex(points);
  expect(index.byArea.get("A")?.map((p) => p.properties.id)).toEqual(["c", "a", "b"]);
  expect(index.byArea.get("B")).toEqual([index.byId.get("d")]);
  expect(points.map((p) => p.properties.id)).toEqual(["b", "d", "a", "c"]);
});
