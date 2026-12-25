import { expect, test } from "vitest";
import type { RankedStation } from "./jr-ranking";
import type { Station } from "./jr-stations";
import type { Municipality } from "./municipalities";
import { isNearBasisJr, selectStations } from "./station-selection";

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];
const municipalities: Municipality[] = [
  {
    code: "13101",
    name: "東京",
    geometry: { type: "Polygon", coordinates: [rect(139.5, 35.5, 139.9, 35.9)] },
  },
  {
    code: "12101",
    name: "千葉",
    geometry: { type: "Polygon", coordinates: [rect(139.9, 35, 142, 37)] },
  },
];
const ranked = (
  stationId: string,
  stationName: string,
  coordinates: [number, number],
  passengersPerDay: number,
  rank: number,
): RankedStation => ({
  stationId,
  stationName,
  coordinates,
  passengersPerDay,
  rank,
  passengerYear: 2024,
});
const station = (
  stationId: string,
  stationName: string,
  coordinates: [number, number],
): Station => ({
  stationId,
  stationName,
  coordinates,
});

test("計画07 §5.1の最小例: 同数・東京・同一ID・近接を除外し表示順位を振り直す", () => {
  const jrRanked = [
    ranked("000001", "A", [139.7, 35.7], 10000, 1),
    ranked("000002", "B", [140.1, 35.7], 6362, 2),
  ];
  const totals = [
    { stationId: "000003", name: "C", passengers: 6361 },
    { stationId: "000004", name: "D", passengers: 6362 },
    { stationId: "000005", name: "E", passengers: 6363 },
    { stationId: "000006", name: "F", passengers: 9000 },
    { stationId: "000002", name: "B", passengers: 12000 },
    { stationId: "000007", name: "G", passengers: 8000 },
    { stationId: "000008", name: "H", passengers: 7000 },
  ];
  const nonJrStations = [
    station("000003", "C", [141.5, 36.5]),
    station("000004", "D", [141.6, 36.5]),
    station("000005", "E", [141.0, 36.5]),
    station("000006", "F", [139.75, 35.75]),
    station("000002", "B", [140.1, 35.7]),
    station("000007", "G", [140.1, 35.707]),
    station("000008", "H", [141.0, 36.5045]),
  ];
  const args = {
    jrRanked,
    jrStationIds: new Set(["000001", "000002", "000099"]),
    nonJrTotals: totals,
    nonJrStations,
    municipalities,
  };
  const result = selectStations(args);
  expect(result.stations.map((s) => [s.rank, s.stationName, s.passengersPerDay])).toEqual([
    [1, "A", 10000],
    [2, "H", 7000],
    [3, "E", 6363],
    [4, "B", 6362],
  ]);
  expect([...result.wideIds].sort()).toEqual(["000002", "000005", "000008"]);
  expect(result.audit).toMatchObject({
    threshold: 6362,
    excludedBelowOrEqual: 2,
    excludedSameIdAsJr: 1,
    excludedTokyo: 1,
    excludedNearJr: 1,
    adoptedNonJr: 2,
  });
  expect(result.audit.nearJr[0]?.jrStationId).toBe("000002");
  expect(result.audit.nearJr[0]?.distanceMeters).toBeGreaterThan(700);
  expect(result.audit.nearJr[0]?.distanceMeters).toBeLessThan(1200);
  // input order does not change the result; JR ranks are not mutated
  const reversed = selectStations({
    ...args,
    nonJrTotals: [...totals].reverse(),
    nonJrStations: [...nonJrStations].reverse(),
  });
  expect(reversed.stations.map((s) => s.stationId)).toEqual(
    result.stations.map((s) => s.stationId),
  );
  expect(jrRanked.map((s) => s.rank)).toEqual([1, 2]);
});

test("神奈川だけ4.8km、他県は1.2km以内を除外", () => {
  expect([1200, 1200.01, 4800, 4800.01].map((d) => isNearBasisJr(d, "12"))).toEqual([
    true,
    false,
    false,
    false,
  ]);
  expect([1200, 1200.01, 4800, 4800.01].map((d) => isNearBasisJr(d, "14"))).toEqual([
    true,
    true,
    true,
    false,
  ]);
});

test("JR800駅＋非JR2駅で802駅を返す（結合後に800で切らない）", () => {
  const jrRanked = Array.from({ length: 800 }, (_, i) =>
    ranked(String(i + 1).padStart(6, "0"), `駅${i + 1}`, [130 + i * 0.01, 30], 10000 - i, i + 1),
  );
  const big: Municipality[] = [
    {
      code: "12101",
      name: "千葉",
      geometry: { type: "Polygon", coordinates: [rect(129, 29, 145, 40)] },
    },
  ];
  const result = selectStations({
    jrRanked,
    jrStationIds: new Set(jrRanked.map((s) => s.stationId)),
    nonJrTotals: [
      { stationId: "900001", name: "X", passengers: 20000 },
      { stationId: "900002", name: "Y", passengers: 19000 },
    ],
    nonJrStations: [station("900001", "X", [130, 36]), station("900002", "Y", [131, 36])],
    municipalities: big,
  });
  expect(result.stations).toHaveLength(802);
  expect(result.stations[0]?.stationName).toBe("X");
  expect(result.wideIds.size).toBe(802);
});

test("追加0件ならJR駅を維持し、候補のN02欠落・駅名不一致は失敗する", () => {
  const jrRanked = [ranked("000001", "A", [140.1, 35.7], 10000, 1)];
  const base = {
    jrRanked,
    jrStationIds: new Set(["000001"]),
    municipalities,
  };
  expect(
    selectStations({ ...base, nonJrTotals: [], nonJrStations: [] }).stations.map(
      (s) => s.stationId,
    ),
  ).toEqual(["000001"]);
  expect(() =>
    selectStations({
      ...base,
      nonJrTotals: [{ stationId: "000002", name: "B", passengers: 20000 }],
      nonJrStations: [],
    }),
  ).toThrow("000002");
  expect(() =>
    selectStations({
      ...base,
      nonJrTotals: [{ stationId: "000002", name: "B", passengers: 20000 }],
      nonJrStations: [station("000002", "C", [141, 36.5])],
    }),
  ).toThrow("000002");
});

test("県境ではBの所在地で決め、より近い別のJR駅があれば復活しない", () => {
  const border = [
    {
      code: "14001",
      name: "神奈川",
      geometry: { type: "Polygon" as const, coordinates: [rect(139, 35, 140, 36)] },
    },
    {
      code: "22001",
      name: "静岡",
      geometry: { type: "Polygon" as const, coordinates: [rect(140, 35, 141, 36)] },
    },
  ];
  const run = (a: number, b: number, second = false) => {
    const jrRanked = [ranked("000001", "A", [a, 35.5], 8000, 1)];
    if (second) jrRanked.push(ranked("000002", "C", [b + 0.003, 35.5], 7000, 2));
    return selectStations({
      jrRanked,
      jrStationIds: new Set(jrRanked.map((s) => s.stationId)),
      nonJrTotals: [{ stationId: "000003", name: "B", passengers: 9000 }],
      nonJrStations: [station("000003", "B", [b, 35.5])],
      municipalities: border,
    }).stations.map((s) => s.stationName);
  };
  expect(run(139.98, 140.01)).toEqual(["B", "A"]);
  expect(run(140.01, 139.98)).toEqual(["A"]);
  expect(run(139.98, 140.01, true)).toEqual(["A", "C"]);
  expect(run(140.01, 139.94)).toEqual(["B", "A"]);
});

test("東京23区外のJRだけ広域に追加し、非JR採用の基準は変えない", () => {
  const jrRanked = [
    ranked("A", "A", [139.6, 35.6], 200, 1),
    ranked("B", "B", [139.499, 35.501], 100, 2),
  ];
  const result = selectStations({
    jrRanked,
    jrStationIds: new Set(["A", "B"]),
    nonJrStations: [station("C", "C", [139.45, 35.6]), station("D", "D", [139.491, 35.49])],
    nonJrTotals: ["C", "D"].map((name) => ({ name, stationId: name, passengers: 150 })),
    municipalities: [
      ...municipalities,
      {
        code: "13202",
        name: "市",
        geometry: { type: "Polygon", coordinates: [rect(139.4, 35.5, 139.5, 36)] },
      },
      {
        code: "14101",
        name: "区",
        geometry: { type: "Polygon", coordinates: [rect(139.4, 35, 139.5, 35.5)] },
      },
    ],
  });
  expect(result.audit.excludedTokyo).toBe(1);
  expect(result.wideIds).toEqual(new Set(["B", "D"]));
});
