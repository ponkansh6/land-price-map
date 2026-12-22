import { expect, test } from "vitest";
import { extractJrStations } from "./jr-stations";

test("JRの線だけから駅の代表位置を求める", () => {
  const feature = (kind: string, code: string, coordinates: number[][]) => ({
    type: "Feature",
    properties: { N02_002: kind, N02_005: "駅", N02_005c: code, N02_005g: "01" },
    geometry: { type: "LineString", coordinates },
  });
  const stations = extractJrStations({
    type: "FeatureCollection",
    features: [
      feature("2", "a", [
        [130, 30],
        [130.001, 30],
        [130.004, 30],
      ]),
      feature("4", "b", [
        [131, 30],
        [132, 30],
      ]),
    ],
  });
  expect(stations).toHaveLength(1);
  expect(stations[0].stationId).toBe("01");
  expect(stations[0].coordinates[0]).toBeCloseTo(130.002, 6);
});

test("同じ駅コードの重複線を一度だけ数え、MultiLineStringを読める", () => {
  const feature = (geometry: { type: string; coordinates: number[][] | number[][][] }) => ({
    type: "Feature",
    properties: { N02_002: "2", N02_005: "駅", N02_005c: "a", N02_005g: "01" },
    geometry,
  });
  const line = [
    [130, 30],
    [130.002, 30],
  ];
  const stations = extractJrStations({
    type: "FeatureCollection",
    features: [
      feature({ type: "LineString", coordinates: line }),
      feature({ type: "LineString", coordinates: [...line].reverse() }),
      feature({
        type: "MultiLineString",
        coordinates: [
          [
            [130.006, 30],
            [130.008, 30],
          ],
        ],
      }),
    ],
  });
  expect(stations[0].coordinates[0]).toBeCloseTo(130.004, 5);
});
