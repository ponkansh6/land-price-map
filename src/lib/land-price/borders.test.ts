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
  // municipal: same-prefecture shared edge only, recorded on both sides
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
  // prefecture: cross-prefecture shared edge (12102/13101) only, both sides
  expect(areas.map((a) => borderFeatures(a)[1].geometry.coordinates)).toEqual([
    [],
    [
      [
        [2, 0],
        [2, 1],
      ],
    ],
    [
      [
        [2, 1],
        [2, 0],
      ],
    ],
  ]);
  expect(areas.map((a) => borderFeatures(a)[1].id)).toEqual([
    "prefecture:outside:12101",
    "prefecture:outside:12102",
    "prefecture:outside:13101",
  ]);
  // other-outline: outer/coast edges, neither shared edge included
  const other = areas.map((a) => borderFeatures(a)[2]);
  expect(other.map((f) => f.id)).toEqual([
    "other-outline:outside:12101",
    "other-outline:outside:12102",
    "other-outline:outside:13101",
  ]);
  expect(other[1].geometry.coordinates).toEqual([
    [
      [1, 0],
      [2, 0],
    ],
    [
      [2, 1],
      [1, 1],
    ],
  ]);
  // every edge in exactly one kind: 4 edges per rectangle
  for (const a of areas) {
    const total = borderFeatures(a).reduce(
      (n, f) => n + f.geometry.coordinates.reduce((m, line) => m + line.length - 1, 0),
      0,
    );
    expect(total).toBe(4);
  }
});
test("穴・飛び地・駅圏面は境界分類の対象外", () => {
  const outside = {
    properties: { kind: "outside", code: "12101", areaId: "outside:12101" },
    geometry: {
      type: "MultiPolygon" as const,
      coordinates: [
        [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
            [0, 0],
          ],
          [
            [0.5, 0.5],
            [1.5, 0.5],
            [1.5, 1.5],
            [0.5, 1.5],
            [0.5, 0.5],
          ],
        ],
        [
          [
            [3, 0],
            [4, 0],
            [4, 1],
            [3, 1],
            [3, 0],
          ],
        ],
      ],
    },
  };
  const station = {
    properties: { kind: "station", code: undefined, areaId: "station:000001" },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    },
  };
  markBorders([outside, station]);
  expect(borderFeatures(station)).toEqual([]);
  const features = borderFeatures(outside);
  expect(features[0].geometry.coordinates).toEqual([]);
  expect(features[1].geometry.coordinates).toEqual([]);
  const total = features.reduce(
    (n, f) => n + f.geometry.coordinates.reduce((m, line) => m + line.length - 1, 0),
    0,
  );
  expect(total).toBe(12);
});
test("旧データ（prefectural配列なし）は未分類を従来幅の輪郭に残す", () => {
  const area = {
    properties: { kind: "outside", code: "12101", areaId: "outside:12101" },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
    },
    municipal: [1, 2],
  };
  const features = borderFeatures(area);
  expect(features[1].geometry.coordinates).toEqual([]);
  expect(features[2].geometry.coordinates).toEqual([
    [
      [0, 0],
      [1, 0],
    ],
    [
      [1, 1],
      [0, 1],
      [0, 0],
    ],
  ]);
});

import { zonePrefectureFeature } from "./borders";
test("駅圏内県境は専用kindと一意IDで、クリック用areaIdを持たない", () => {
  const area = {
    properties: { kind: "station", areaId: "station:004387" },
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    },
    zonePrefectureLines: [
      [
        [0.5, 0],
        [0.5, 1],
      ],
    ],
  };
  expect(zonePrefectureFeature(area)).toEqual({
    type: "Feature",
    id: "zone-prefecture:station:004387",
    properties: { kind: "zone-prefecture" },
    geometry: { type: "MultiLineString", coordinates: area.zonePrefectureLines },
  });
  expect(zonePrefectureFeature({ ...area, zonePrefectureLines: [] })?.geometry.coordinates).toEqual(
    [],
  );
  expect(zonePrefectureFeature({ ...area, zonePrefectureLines: undefined })).toBeNull();
  expect(
    borderFeatures({
      ...area,
      properties: { kind: "outside", code: "13101", areaId: "outside:13101" },
    }).map((f) => f.properties?.kind),
  ).toEqual(["municipal", "prefecture", "other-outline"]);
});
