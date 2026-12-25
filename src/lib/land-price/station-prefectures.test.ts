import { expect, test } from "vitest";
import type { Municipality } from "./municipalities";
import { resolveStationLocations, isTokyoWard } from "./station-prefectures";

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

test("23区だけを除く", () => {
  for (let i = 1; i <= 47; i++) expect(isTokyoWard(String(i).padStart(2, "0") + "201")).toBe(false);
  for (const code of ["13101", "13123"]) expect(isTokyoWard(code)).toBe(true);
  for (const code of ["13100", "13124", "13303", "14101"]) expect(isTokyoWard(code)).toBe(false);
});
test("区と市の重複は停止し、例外は未一致時のみ使う", () => {
  const area = (code: string) =>
    muni(code, { type: "Polygon", coordinates: [rect(139, 35, 140, 36)] });
  const run = (...codes: string[]) =>
    resolveStationLocations([station("003728", [139.5, 35.5])], codes.map(area)).get("003728");
  expect(run()?.inTokyo23).toBe(true);
  expect(run("13202", "13201")?.inTokyo23).toBe(false);
  expect(run("13101", "13102")?.inTokyo23).toBe(true);
  expect(() => run("13123", "13202")).toThrow("003728");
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
  expect(() => resolveStationLocations([station("h", [139.5, 35.5])], [withHole])).toThrow(/h/);
  // exclave part resolves to Tokyo
  expect(
    resolveStationLocations([station("x", [142.2, 35.2])], [exclave]).get("x")?.prefecture,
  ).toBe("13");
  // overlapping municipalities of the same prefecture resolve
  expect(
    resolveStationLocations([station("s", [139.8, 35.2])], [withHole, samePref]).get("s")
      ?.prefecture,
  ).toBe("11");
  // overlapping different prefectures -> unresolved
  const tokyo = muni("13002", { type: "Polygon", coordinates: [rect(139.5, 35, 140.5, 36)] });
  expect(() => resolveStationLocations([station("m", [139.8, 35.2])], [withHole, tokyo])).toThrow(
    /m/,
  );
  // exception applies only when nothing matches
  expect(
    resolveStationLocations([station("h", [139.5, 35.5])], [withHole], { h: "13101" }).get("h")
      ?.prefecture,
  ).toBe("13");
});
