import { expect, test } from "vitest";
import type { RankedStation } from "./jr-ranking";
import type { Station } from "./jr-stations";
import type { Municipality } from "./municipalities";
import { isNearBasisJr, selectStations, selectWideStationIds } from "./station-selection";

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
    thresholdRank: 2,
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
  expect([...result.wideIds].sort()).toEqual(["000001", "000002", "000005", "000008"]);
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
    thresholdRank: 1,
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
      thresholdRank: 1,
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

test("東京23区内のJRにも広域を設定し、非JR採用の基準は変えない", () => {
  const jrRanked = [
    ranked("A", "A", [139.6, 35.6], 200, 1),
    ranked("B", "B", [139.499, 35.501], 100, 2),
  ];
  const result = selectStations({
    jrRanked,
    thresholdRank: 2,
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
  expect(result.wideIds).toEqual(new Set(["A", "B", "D"]));
});

const bigChiba: Municipality[] = [
  {
    code: "12101",
    name: "千葉",
    geometry: { type: "Polygon", coordinates: [rect(129, 29, 145, 40)] },
  },
];
const jr1000 = () =>
  Array.from({ length: 1000 }, (_, i) =>
    ranked(
      String(i + 1).padStart(6, "0"),
      `駅${i + 1}`,
      [130 + i * 0.01, 30],
      10000 - (i + 1),
      i + 1,
    ),
  );
test("JR1000駅: 非描画は800位9200人超、描画は1000位9000人超だけ採用", () => {
  const jrRanked = jr1000();
  const mk = (id: string, passengers: number, lon: number) => ({
    total: { stationId: id, name: id, passengers },
    station: station(id, id, [lon, 36]),
  });
  const cands = [
    mk("900001", 9001, 130),
    mk("900002", 9200, 131),
    mk("900003", 9201, 132),
    mk("900004", 9202, 133),
    mk("900005", 9000, 134),
    mk("900006", 9001, 135),
    mk("900007", 9200, 136),
  ];
  const result = selectStations({
    jrRanked,
    jrStationIds: new Set(jrRanked.map((s) => s.stationId)),
    nonJrTotals: cands.map((c) => c.total),
    nonJrStations: cands.map((c) => c.station),
    municipalities: bigChiba,
    drawnStationIds: new Set(["900005", "900006", "900007"]),
  });
  expect(result.stations).toHaveLength(1004);
  expect(result.audit).toMatchObject({
    threshold: 9200,
    thresholdStationId: "000800",
    drawnThreshold: 9000,
    drawnThresholdStationId: "001000",
    excludedBelowOrEqual: 3,
    adoptedNonJr: 4,
  });
  const adoptedIds = result.stations.map((s) => s.stationId);
  expect(adoptedIds).toContain("900003");
  expect(adoptedIds).toContain("900006");
  expect(adoptedIds).not.toContain("900001");
  expect(adoptedIds).not.toContain("900005");
  // display ranks are consecutive and passenger-ordered
  expect(result.stations.map((s) => s.rank)).toEqual(Array.from({ length: 1004 }, (_, i) => i + 1));
});
test("追加JR（801〜1000位）も近接除外に使い、東京の追加JRは使わない", () => {
  const jrRanked = [
    ranked("000001", "A", [141.5, 36.5], 10000, 1),
    ranked("000002", "B", [141.6, 36.5], 9200, 2),
    ranked("000003", "C", [140.1, 35.7], 9000, 3),
  ];
  const base = {
    jrRanked,
    thresholdRank: 2,
    jrStationIds: new Set(["000001", "000002", "000003"]),
    nonJrTotals: [{ stationId: "900001", name: "X", passengers: 9500 }],
    nonJrStations: [station("900001", "X", [140.1, 35.7045])],
  };
  const near = selectStations({ ...base, municipalities });
  expect(near.stations.map((s) => s.stationId)).not.toContain("900001");
  expect(near.audit.nearJr[0]?.jrStationId).toBe("000003");
  // C inside Tokyo: not a basis station, X (Chiba) is adopted
  const tokyoC = [jrRanked[0], jrRanked[1], ranked("000003", "C", [139.85, 35.7], 9000, 3)];
  const adopted = selectStations({
    ...base,
    jrRanked: tokyoC,
    nonJrStations: [station("900001", "X", [139.95, 35.7045])],
    municipalities,
  });
  expect(adopted.stations.map((s) => s.stationId)).toContain("900001");
});
test("神奈川の非JRは県外の基準JRから約3kmでも除外、他県の非JRは採用", () => {
  const border: Municipality[] = [
    {
      code: "14001",
      name: "神奈川",
      geometry: { type: "Polygon", coordinates: [rect(139, 35, 140, 36)] },
    },
    {
      code: "22001",
      name: "静岡",
      geometry: { type: "Polygon", coordinates: [rect(140, 35, 141, 36)] },
    },
  ];
  const run = (jrLon: number, xLon: number) =>
    selectStations({
      jrRanked: [ranked("000001", "A", [jrLon, 35.5], 8000, 1)],
      thresholdRank: 1,
      jrStationIds: new Set(["000001"]),
      nonJrTotals: [{ stationId: "900001", name: "X", passengers: 9000 }],
      nonJrStations: [station("900001", "X", [xLon, 35.5])],
      municipalities: border,
    }).stations.map((s) => s.stationName);
  // ~3km apart across the border (0.033 deg lon at lat 35.5)
  expect(run(140.016, 139.983)).toEqual(["A"]); // X in Kanagawa: excluded
  expect(run(139.983, 140.016)).toEqual(["X", "A"]); // X in Shizuoka: adopted
});
test("近接例外: 描画路線乗り入れ＋最寄り基準JRを厳密に上回る場合だけ採用", () => {
  const jrRanked = [
    ranked("000001", "J1", [140.1, 35.709], 12000, 1),
    ranked("000002", "J2", [140.1, 35.7045], 7000, 2),
    ranked("000003", "J3", [141.5, 36.5], 6000, 3),
  ];
  const run = (passengers: number, drawn: boolean, lon = 140.1, lat = 35.7) =>
    selectStations({
      jrRanked,
      thresholdRank: 3,
      jrStationIds: new Set(["000001", "000002", "000003"]),
      nonJrTotals: [{ stationId: "900001", name: "X", passengers }],
      nonJrStations: [station("900001", "X", [lon, lat])],
      municipalities,
      drawnStationIds: drawn ? new Set(["900001"]) : new Set<string>(),
    });
  const exception = run(7001, true);
  expect(exception.stations.map((s) => s.stationId)).toContain("900001");
  expect(exception.audit.excludedNearJr).toBe(0);
  expect(exception.audit.nearJrExceptions).toEqual([
    expect.objectContaining({
      stationId: "900001",
      jrStationId: "000002",
      passengers: 7001,
      jrPassengers: 7000,
    }),
  ]);
  expect(run(7000, true).stations.map((s) => s.stationId)).not.toContain("900001");
  expect(run(6999, true).stations.map((s) => s.stationId)).not.toContain("900001");
  expect(run(7001, false).stations.map((s) => s.stationId)).not.toContain("900001");
  expect(run(7001, false, 141, 36.5).stations.map((s) => s.stationId)).toContain("900001");
  // below threshold / same ID / Tokyo never reach the exception
  expect(run(6000, true).audit.excludedBelowOrEqual).toBe(1);
});
test("基準順位が範囲外・非整数なら失敗する", () => {
  const jrRanked = [ranked("000001", "A", [140.1, 35.7], 10000, 1)];
  const base = {
    jrRanked,
    jrStationIds: new Set(["000001"]),
    nonJrTotals: [],
    nonJrStations: [],
    municipalities,
  };
  expect(() => selectStations(base)).toThrow();
  expect(() => selectStations({ ...base, thresholdRank: 0 })).toThrow();
  expect(() => selectStations({ ...base, thresholdRank: 1.5 })).toThrow();
  expect(() => selectStations({ ...base, thresholdRank: 1, drawnThresholdRank: 2 })).toThrow();
});

test("広域は自駅を除く半径4.8km以内の14駅まで。徒歩圏内・広域対象外の駅も数える", () => {
  const group = Array.from({ length: 15 }, (_, i) =>
    ranked(String(i), String(i), [139, 35 + i * 0.0001], 1000, i + 1),
  );
  const extra = (meters: number) => ranked("X", "X", [139, 35 + meters / 111195.08], 900, 16);
  expect(selectWideStationIds(group).size).toBe(15);
  expect(selectWideStationIds([...group, extra(4799)])).toEqual(new Set());
  const stations = [...group, extra(4801)];
  expect(selectWideStationIds(stations)).toEqual(new Set(["0", "X"]));
  expect(selectWideStationIds(stations.reverse())).toEqual(new Set(["0", "X"]));
});
