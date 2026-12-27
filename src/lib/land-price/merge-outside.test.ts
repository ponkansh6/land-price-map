import { expect, test } from "vitest";
import type { Polygon } from "geojson";
import type { AreaFeature, OutsideAreaFeature, StationAreaFeature } from "./jr-zones";
import { mergeZones } from "./merge-zones";
import { outsideAreaKm2 } from "./merge-outside";
import { pointInGeometry } from "./geometry";

const rect = (x: number, y: number, w: number, h: number) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y],
];
const small = rect(139, 35, 0.002, 0.001);
const stats = {
  median: null,
  count: 0,
  l01Count: 0,
  l02Count: 0,
  displayCount: 0,
  displayMedian: null,
  tradeCount: 0,
  tradeWindowQuarters: 0,
  tradeEnd: "",
  tradeAdjustment: "none",
} as const;
function outside(...rings: Polygon["coordinates"]): OutsideAreaFeature {
  return {
    type: "Feature",
    properties: { ...stats, kind: "outside", areaId: "outside:13101", code: "13101", name: "区" },
    geometry: { type: "MultiPolygon", coordinates: rings.map((r) => [r]) },
  };
}
function station(id: string, ring: number[][], priced = true): StationAreaFeature {
  return {
    type: "Feature",
    properties: {
      ...stats,
      kind: "station",
      stationId: id,
      areaId: "station:" + id,
      stationName: id,
      rank: 1,
      passengersPerDay: 100,
      passengerYear: 2024,
      centerLon: ring[0][0],
      centerLat: ring[0][1],
      ...(priced ? { displayCount: 1, displayMedian: 10, count: 1, l01Count: 1, median: 10 } : {}),
    },
    geometry: { type: "Polygon", coordinates: [ring] },
  };
}
const left = station("left", rect(138.99, 35, 0.01, 0.01));
const south = station("south", rect(139, 34.99, 0.01, 0.01));
const run = (...features: AreaFeature[]) => mergeZones(features, [], {});
test("合計が0.2km²を超えても各部分が0.2km²以下ならそれぞれ統合する", () => {
  const pieces = outside(rect(139, 35, 0.008, 0.002), rect(139, 35.003, 0.008, 0.002));
  expect(outsideAreaKm2(pieces.geometry)).toBeGreaterThan(0.2);
  expect(run(pieces, left).remaining.get("outside:13101")).toBeNull();
});

test("大きな本体は残し、隣接駅圏のある小さな飛び地だけを統合する", () => {
  const main = rect(139, 35.003, 0.008, 0.003);
  const { remaining, merged } = run(outside(main, small), left);
  expect(remaining.get("outside:13101")?.coordinates).toEqual([[main]]);
  const fill = merged.get("station:left")!.coastalDisplay.fill!;
  expect(pointInGeometry([139.001, 35.0005], fill)).toBe(true);
  expect(pointInGeometry([139.001, 35.004], fill)).toBe(false);
});

test("穴の面積を除外し、駅圏外に地点があれば統合しない", () => {
  const withHole = outside(small);
  withHole.geometry = {
    type: "Polygon",
    coordinates: [rect(139, 35, 0.005, 0.005), rect(139.0001, 35.0001, 0.004, 0.004).reverse()],
  };
  expect(outsideAreaKm2(withHole.geometry)).toBeCloseTo(0.091, 3);
  expect(run(withHole, left).remaining.get("outside:13101")).toBeNull();
  const priced = outside(small);
  Object.assign(priced.properties, {
    count: 1,
    l01Count: 1,
    displayCount: 1,
    median: 10,
    displayMedian: 10,
  });
  expect(run(priced, left).remaining.size).toBe(0);
});
test("共有境界が長い駅圏に統合して内部の線を消し、点接触の飛び地は残す", () => {
  const island = rect(139.01, 35, 0.001, 0.001);
  const { merged, remaining } = run(outside(small, island), left, south);
  expect(remaining.get("outside:13101")?.coordinates).toEqual([[island]]);
  expect([...merged.keys()]).toEqual(["station:south"]);
  const display = merged.get("station:south")!.coastalDisplay;
  expect(pointInGeometry([139.001, 35.0005], display.fill!)).toBe(true);
  expect(display.outline?.type).toBe("MultiLineString");
  if (display.outline?.type === "MultiLineString")
    for (const line of display.outline.coordinates) {
      for (let i = 1; i < line.length; i++)
        if (line[i - 1][1] === 35 && line[i][1] === 35)
          expect(Math.min(line[i - 1][0], line[i][0])).toBeGreaterThanOrEqual(139.002 - 1e-10);
    }
});
test("価格のある隣接先を優先し、ない場合は接する駅圏に統合。海上では接続しない", () => {
  const empty = station("empty", south.geometry.coordinates[0], false);
  expect(run(outside(small), left, empty).merged.has("station:left")).toBe(true);
  expect(run(outside(small), empty).merged.has("station:empty")).toBe(true);
  expect(
    mergeZones([outside(small), left], [], { "station:left": { fill: null, outline: null } })
      .remaining.size,
  ).toBe(0);
});
