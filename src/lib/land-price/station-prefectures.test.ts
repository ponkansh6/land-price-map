import { expect, test } from "vitest";
import type { Municipality } from "./municipalities";
import {
  resolveStationPrefectures,
  wideStationIds,
  WIDE_EXCLUDED_PREFECTURES,
} from "./station-prefectures";

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];
function muni(code: string, geometry: Municipality["geometry"]): Municipality {
  return { code, name: code, geometry };
}
const station = (id: string, coordinates: [number, number]) => ({
  stationId: id,
  stationName: id,
  coordinates,
});

test("除外7都府県と対象県", () => {
  expect([...WIDE_EXCLUDED_PREFECTURES].sort()).toEqual(["12", "13", "14", "23", "26", "27", "40"]);
  const prefs = new Map([
    ["a", "01"],
    ["b", "11"],
    ["c", "28"],
    ["d", "41"],
    ["e", "13"],
    ["f", "27"],
  ]);
  expect([...wideStationIds(prefs)].sort()).toEqual(["a", "b", "c", "d"]);
});

test("穴・飛び地・同県境界・複数県・未解決を区別する", () => {
  const withHole = muni("11001", {
    type: "Polygon",
    coordinates: [rect(139, 35, 140, 36), rect(139.4, 35.4, 139.6, 35.6)],
  });
  const exclave = muni("13001", {
    type: "MultiPolygon",
    coordinates: [[rect(141, 35, 141.5, 35.5)], [rect(142, 35, 142.5, 35.5)]],
  });
  const samePref = muni("11002", { type: "Polygon", coordinates: [rect(139.5, 35, 140.5, 36)] });
  // inside hole only -> unresolved
  expect(() => resolveStationPrefectures([station("h", [139.5, 35.5])], [withHole])).toThrow(/h/);
  // exclave part resolves to Tokyo
  expect(resolveStationPrefectures([station("x", [142.2, 35.2])], [exclave]).get("x")).toBe("13");
  // overlapping municipalities of the same prefecture resolve
  expect(
    resolveStationPrefectures([station("s", [139.8, 35.2])], [withHole, samePref]).get("s"),
  ).toBe("11");
  // overlapping different prefectures -> unresolved
  const tokyo = muni("13002", { type: "Polygon", coordinates: [rect(139.5, 35, 140.5, 36)] });
  expect(() => resolveStationPrefectures([station("m", [139.8, 35.2])], [withHole, tokyo])).toThrow(
    /m/,
  );
  // exception applies only when nothing matches
  expect(
    resolveStationPrefectures([station("h", [139.5, 35.5])], [withHole], { h: "13" }).get("h"),
  ).toBe("13");
});
