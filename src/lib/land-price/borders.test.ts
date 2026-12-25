import { expect, test } from "vitest";
import { markBorders, borderFeatures } from "./borders";
test("県内の逆向き共有辺だけ細くし、県境と海岸は維持", () => {
  const areas = ["12101", "12102", "13101"].map((code, x) => ({
    properties: { kind: "outside", code, areaId: "outside:" + code },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [x, 0],
          [x + 1, 0],
          [x + 1, 1],
          [x, 1],
          [x, 0],
        ],
      ],
    },
  }));
  markBorders(areas);
  expect(areas.map((a) => borderFeatures(a)[0].geometry.coordinates)).toEqual([
    [
      [
        [1, 0],
        [1, 1],
      ],
    ],
    [
      [
        [1, 1],
        [1, 0],
      ],
    ],
    [],
  ]);
});
