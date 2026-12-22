import { describe, expect, test } from "vitest";
import {
  SCHEMA_VERSION,
  buildPointsGeoJson,
  dedupePoints,
  extractPrefecturalPoints,
  extractResidentialPoints,
  median,
  type LandPoint,
} from "./data";

function l01Feature(overrides: Record<string, unknown> = {}, coordinates = [141.32, 43.06]) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates },
    properties: {
      L01_001: "01101",
      L01_002: "000",
      L01_003: "001",
      L01_007: 2026,
      L01_008: 459000,
      L01_025: "北海道札幌市中央区大通西28丁目",
      ...overrides,
    },
  };
}
function l02Feature(overrides: Record<string, unknown> = {}, coordinates = [141.32, 43.06]) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates },
    properties: {
      L02_001: "000",
      L02_002: "001",
      L02_005: 2026,
      L02_006: 266000,
      L02_020: "01101",
      L02_022: "北海道札幌市中央区大通西28丁目",
      L02_054: 0,
      ...overrides,
    },
  };
}
function collection(features: unknown[]) {
  return { type: "FeatureCollection", features };
}

describe("extractResidentialPoints (L01)", () => {
  test("住宅地000のみ残し、出典付きID・評価日を付ける", () => {
    const points = extractResidentialPoints(
      collection([l01Feature(), l01Feature({ L01_002: "005", L01_003: "002" })]),
    );
    expect(points).toEqual([
      {
        id: "L01:01101-000-001",
        code: "01101",
        address: "北海道札幌市中央区大通西28丁目",
        price: 459000,
        coordinates: [141.32, 43.06],
        source: "L01",
        valuationDate: "2026-01-01",
      },
    ]);
  });

  test.each([
    ["重複ID", collection([l01Feature(), l01Feature()])],
    ["不正年", collection([l01Feature({ L01_007: 2025 })])],
    ["負価格", collection([l01Feature({ L01_008: -1 })])],
    ["不正座標", collection([l01Feature({}, [43.06, 141.32])])],
    ["住所欠落", collection([l01Feature({ L01_025: "" })])],
  ])("%sは診断付きで失敗する", (_name, input) => {
    expect(() => extractResidentialPoints(input)).toThrow(/件|重複|不正|欠落/);
  });
});

describe("extractPrefecturalPoints (L02)", () => {
  test("住宅地000のみ残し、L01と番号が同じでもIDは衝突しない", () => {
    const points = extractPrefecturalPoints(
      collection([l02Feature(), l02Feature({ L02_001: "005", L02_002: "002" })]),
    );
    expect(points).toEqual([
      {
        id: "L02:01101-000-001",
        code: "01101",
        address: "北海道札幌市中央区大通西28丁目",
        price: 266000,
        coordinates: [141.32, 43.06],
        source: "L02",
        valuationDate: "2026-07-01",
        commonFlag: 0,
      },
    ]);
  });

  test.each([
    ["0円", collection([l02Feature({ L02_006: 0 })])],
    ["異常年", collection([l02Feature({ L02_005: 2025 })])],
    ["壊れた座標", collection([l02Feature({}, [43.06, 141.32])])],
    ["フラグ欠落", collection([l02Feature({ L02_054: undefined })])],
    ["未知フラグ", collection([l02Feature({ L02_054: 2 })])],
    ["コード欠落", collection([l02Feature({ L02_020: "1101" })])],
  ])("%sは診断付きで失敗する", (_name, input) => {
    expect(() => extractPrefecturalPoints(input)).toThrow(/件|不正|欠落/);
  });
});

function point(overrides: Partial<LandPoint>): LandPoint {
  return {
    id: "L01:01101-000-001",
    code: "01101",
    address: "北海道札幌市中央区大通西28丁目",
    price: 100000,
    coordinates: [141.32, 43.06],
    source: "L01",
    valuationDate: "2026-01-01",
    ...overrides,
  };
}
const l02Point = (overrides: Partial<LandPoint> = {}) =>
  point({
    id: "L02:01101-000-001",
    source: "L02",
    valuationDate: "2026-07-01",
    commonFlag: 0,
    ...overrides,
  });

describe("dedupePoints", () => {
  test("共通フラグ1は住所が違っても公示だけ残す", () => {
    const result = dedupePoints([point({})], [l02Point({ commonFlag: 1, address: "別の住所" })]);
    expect(result.points.map((p) => p.id)).toEqual(["L01:01101-000-001"]);
    expect(result.removedCommon).toBe(1);
  });

  test("フラグ0でも同コード・同住所・約3mは公示のみ残し監査記録を返す", () => {
    const near: [number, number] = [141.32, 43.06 + 3 / 111195];
    const result = dedupePoints([point({})], [l02Point({ coordinates: near })]);
    expect(result.points).toHaveLength(1);
    expect(result.removedSameAddress).toHaveLength(1);
    expect(result.removedSameAddress[0]?.l02Id).toBe("L02:01101-000-001");
    expect(result.removedSameAddress[0]?.distanceMeters).toBeGreaterThan(0);
    expect(result.removedSameAddress[0]?.distanceMeters).toBeLessThanOrEqual(10);
  });

  test("約3mでも別地番なら両方残る", () => {
    const near: [number, number] = [141.32, 43.06 + 3 / 111195];
    const result = dedupePoints(
      [point({})],
      [l02Point({ coordinates: near, address: "北海道札幌市中央区大通西29丁目" })],
    );
    expect(result.points).toHaveLength(2);
  });

  test("同住所で10m超・複数候補は要確認として失敗する", () => {
    const far: [number, number] = [141.32, 43.06 + 30 / 111195];
    expect(() => dedupePoints([point({})], [l02Point({ coordinates: far })])).toThrow();
    expect(() =>
      dedupePoints([point({}), point({ id: "L01:01101-000-002" })], [l02Point({})]),
    ).toThrow();
  });
});

describe("median", () => {
  test("奇数・偶数・1件・0件", () => {
    expect(median([90000, 1000000, 30000])).toBe(90000);
    expect(median([20000, 90000])).toBe(55000);
    expect(median([12345])).toBe(12345);
    expect(median([])).toBeNull();
  });
});

describe("buildPointsGeoJson", () => {
  test("schemaVersion 6とkind/areaId、駅フィールドは駅圏・広域のみ", () => {
    const points = [point({}), l02Point({ id: "L02:01101-000-009" })];
    const assignments = new Map([
      [
        points[0].id,
        {
          kind: "station" as const,
          areaId: "station:003700",
          stationId: "003700",
          stationName: "新宿",
        },
      ],
      [points[1].id, { kind: "outside" as const, areaId: "outside:01101", code: "01101" }],
    ]);
    const geojson = buildPointsGeoJson(points, assignments);
    expect(SCHEMA_VERSION).toBe(6);
    expect(geojson.schemaVersion).toBe(6);
    expect(geojson.features[0]?.properties).toEqual({
      id: "L01:01101-000-001",
      code: "01101",
      address: "北海道札幌市中央区大通西28丁目",
      price: 100000,
      source: "L01",
      valuationDate: "2026-01-01",
      kind: "station",
      areaId: "station:003700",
      stationId: "003700",
      stationName: "新宿",
    });
    expect(geojson.features[1]?.properties).toMatchObject({
      source: "L02",
      valuationDate: "2026-07-01",
      kind: "outside",
      areaId: "outside:01101",
    });
    expect(geojson.features[1]?.properties).not.toHaveProperty("stationId");
  });

  test("割当のない地点は失敗する", () => {
    expect(() => buildPointsGeoJson([point({})], new Map())).toThrow();
  });
});
