import { expect, test } from "@playwright/test";
import polygonClipping, { type MultiPolygon } from "polygon-clipping";
import { type OverviewArea, displayFeatures } from "../src/lib/land-price/area-details";
import { pointInGeometry } from "../src/lib/land-price/geometry";

test("配信概要で桜山・昭和区の境界が重ならず、御器所との隙間もない", async ({ request }) => {
  const response = await request.get("/data/2026/area-overview.geojson.br");
  expect(response.ok()).toBe(true);
  const { features }: { features: OverviewArea[] } = await response.json();
  function fill(id: string) {
    const area = features.find((f) => f.properties.areaId === id)!;
    const shape = displayFeatures(area)[0].geometry;
    if (shape.type !== "Polygon" && shape.type !== "MultiPolygon") throw new Error(id);
    return shape;
  }
  const sakurayama = fill("station:005563"),
    showa = fill("outside:23107"),
    gokiso = fill("station:005526");
  const polygons = (g: typeof showa) =>
    (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as MultiPolygon;
  expect(polygonClipping.intersection(polygons(sakurayama), polygons(showa))).toEqual([]);
  expect(pointInGeometry([136.928, 35.14535], gokiso)).toBe(true);
  const outside = polygons(showa);
  // The long subpixel spike used to fold back on itself at tile zoom 12.
  expect(
    outside
      .flat(2)
      .some(([x, y]) => Math.abs(x - 136.926012) < 0.00005 && Math.abs(y - 35.153327) < 0.00005),
  ).toBe(false);
});
