import { expect, test } from "vitest";
import { buildPointsGeoJson, type LandPoint } from "./data";
import { buildZones } from "./jr-zones";
import { mergeZones } from "./merge-zones";
import {
  displayFeatures,
  geometryBounds,
  resolveMergedAreas,
  type OverviewArea,
} from "./area-details";
import { buildAreaIndex } from "./map-index";

function fixture() {
  const stations = [139, 139.01, 138.98].map((lon, i) => ({
    stationId: String(i),
    stationName: String(i),
    rank: i + 1,
    passengerYear: 2024 as const,
    passengersPerDay: 1000,
    coordinates: [lon, 35] as [number, number],
  }));
  const points: LandPoint[] = [139.01, 138.98, 139.03].map((lon, i) => ({
    id: String(i),
    code: "13101",
    price: 10000 + i,
    address: String(i),
    source: "L01",
    valuationDate: "2026-01-01",
    coordinates: [lon, 35],
  }));
  const { areas, assignments } = buildZones(stations, [], points, new Set(["0", "1", "2"]));
  return { areas, points: buildPointsGeoJson(points, assignments).features };
}

test("同じ距離帯の共有境界が長い方に統合し、元の統計・駅名・地点所属は保持する", () => {
  const { areas, points } = fixture();
  const { merged } = mergeZones(areas.reverse(), points, {});
  for (const kind of ["station", "wide"]) {
    expect(merged.get(kind + ":0")?.mergedInto).toBe(kind + ":1");
    expect(merged.get(kind + ":1")?.mergedInto).toBeUndefined();
  }
  const overview: OverviewArea[] = areas.map((a) => ({
    ...a,
    bbox: geometryBounds(a.geometry),
    fullResolution: true,
    ...merged.get(a.properties.areaId),
  }));
  const index = buildAreaIndex(resolveMergedAreas(overview));
  const a = index.inner.get("0")!;
  expect(a.properties).toMatchObject({ stationName: "0", displayCount: 0 });
  expect(index.group(a)).toHaveLength(2);
  expect(displayFeatures(a)[0].properties).toMatchObject({
    areaId: "station:0",
    displayMedian: 10000,
    displayCount: 1,
  });
  expect(points[0].properties.areaId).toBe("station:1");
  expect(() =>
    resolveMergedAreas(
      overview.map((f) =>
        f.properties.areaId === "station:0" ? { ...f, mergedInto: "wide:1" } : f,
      ),
    ),
  ).toThrow("統合先");
});

test("元の距離帯に地点がない、陸上で接しない、または取引補完済みの駅は統合しない", () => {
  const { areas, points } = fixture();
  expect(mergeZones(areas, [], {}).merged.size).toBe(0);
  expect(mergeZones(areas, points.slice(0, 1), {}).merged.has("wide:0")).toBe(false);
  expect(
    mergeZones(areas, points, { "station:0": { fill: null, outline: null } }).merged.has(
      "station:0",
    ),
  ).toBe(false);
  const source = areas.find((a) => a.properties.areaId === "station:0")!;
  Object.assign(source.properties, { displayCount: 3, tradeCount: 3, displayMedian: 30000 });
  expect(mergeZones(areas, points, {}).merged.get("station:0")?.mergedInto).toBeUndefined();
});

test("海岸で分断された境界は重なった部分だけを消し、点接触は統合しない", () => {
  const { areas, points } = fixture();
  const pair = areas.filter((a) => ["station:0", "station:1"].includes(a.properties.areaId));
  const clip = (start: number, end: number) => ({
    fill: pair[0].geometry,
    outline: {
      type: "LineString" as const,
      coordinates: [
        [139.005, start],
        [139.005, end],
      ],
    },
  });
  const coast = { "station:0": clip(35, 35.005), "station:1": clip(35.005, 35.008) };
  expect(mergeZones(pair, points, coast).merged.size).toBe(0);
  coast["station:1"] = clip(35.004, 35.002);
  const { merged } = mergeZones(pair, points, coast);
  expect(merged.get("station:0")?.coastalDisplay.outline?.coordinates).toEqual([
    [
      [139.005, 35],
      [139.005, 35.002],
    ],
    [
      [139.005, 35.004],
      [139.005, 35.005],
    ],
  ]);
  expect(merged.get("station:1")?.coastalDisplay.outline).toBeNull();
});

test("価格のある駅まで空の駅圏を経由して連鎖統合しない", () => {
  const { areas, points } = fixture();
  const middle = areas.find((a) => a.properties.areaId === "station:0")!;
  const left = areas.find((a) => a.properties.areaId === "station:2")!;
  Object.assign(left.properties, {
    displayCount: 0,
    displayMedian: null,
    count: 0,
    median: null,
    l01Count: 0,
  });
  const { merged } = mergeZones(areas, points, {});
  expect(merged.get(middle.properties.areaId)?.mergedInto).toBe("station:1");
  expect(merged.has(left.properties.areaId)).toBe(false);
});
