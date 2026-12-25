import { test, expect } from "vitest";
// @ts-expect-error build script uses mapshaper without TS declarations
import { clipZones } from "../../../scripts/clip-zones.mjs";
import { pointInGeometry } from "./geometry";
const rect = (x: number, y: number, w: number, h: number) => [
  [
    [x, y],
    [w, y],
    [w, h],
    [x, h],
    [x, y],
  ],
];
test("海側の塗りと円を除外し、海岸に閉じ線を引かない", async () => {
  const result = await clipZones(
    [
      {
        type: "Feature",
        properties: { areaId: "a" },
        geometry: { type: "Polygon", coordinates: rect(3, 1, 5, 3) },
      },
    ],
    { type: "MultiPolygon", coordinates: [rect(0, 0, 4, 4)] },
  );
  expect(result.a).toBeDefined();
  expect(pointInGeometry([3.5, 2], result.a.fill)).toBe(true);
  expect(pointInGeometry([4.5, 2], result.a.fill)).toBe(false);
  let length = 0;
  for (const line of result.a.outline.coordinates)
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i],
        [u, v] = line[i - 1];
      expect(Math.max(x, u)).toBeLessThanOrEqual(4);
      expect(x === 4 && u === 4).toBe(false);
      length += Math.hypot(x - u, y - v);
    }
  expect(length).toBe(4);
});
test("内陸・全域海上・島全体を含む圏で空の交差結果を区別する", async () => {
  const clip = (coordinates: number[][][]) =>
    clipZones(
      [
        {
          type: "Feature",
          properties: { areaId: "a" },
          geometry: { type: "Polygon", coordinates },
        },
      ],
      { type: "MultiPolygon", coordinates: [rect(0, 0, 4, 4)] },
    );
  expect(await clip(rect(1, 1, 2, 2))).toEqual({});
  expect(await clip(rect(6, 6, 7, 7))).toEqual({ a: { fill: null, outline: null } });
  const island = await clip(rect(-1, -1, 7, 7));
  expect(island.a.outline).toBeNull();
  expect(pointInGeometry([2, 2], island.a.fill)).toBe(true);
});
