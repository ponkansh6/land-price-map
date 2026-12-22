import { describe, expect, test } from "vitest";
import {
  buildPointsGeoJson,
  extractResidentialPoints,
  joinAreas,
  median,
  summarizeByCode,
  validateGeneratedData,
} from "./data";

test("生成結果は地点の欠落と区域の結合漏れを拒否する", () => {
  expect(() => validateGeneratedData([], [])).toThrow("住宅地");
  expect(() => validateGeneratedData(["01101"], ["01101"])).toThrow("01101");
  expect(() => validateGeneratedData(["01101"], [])).not.toThrow();
});

function pointFeature(overrides: Record<string, unknown> = {}, coordinates = [141.32, 43.06]) {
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

function collection(features: unknown[]) {
  return { type: "FeatureCollection", features };
}

describe("extractResidentialPoints", () => {
  test("住宅地000のみ残し、コード・連番・経度緯度順を保持する", () => {
    const points = extractResidentialPoints(
      collection([
        pointFeature(),
        pointFeature({ L01_002: "005", L01_003: "002", L01_008: 9000000 }),
      ]),
    );
    expect(points).toEqual([
      {
        id: "01101-000-001",
        code: "01101",
        address: "北海道札幌市中央区大通西28丁目",
        price: 459000,
        coordinates: [141.32, 43.06],
      },
    ]);
  });

  test.each([
    ["重複ID", collection([pointFeature(), pointFeature()])],
    ["不正年", collection([pointFeature({ L01_007: 2025 })])],
    ["負価格", collection([pointFeature({ L01_008: -1 })])],
    ["小数価格", collection([pointFeature({ L01_008: 100.5 })])],
    ["不正座標", collection([pointFeature({}, [43.06, 141.32])])],
    ["コード欠落", collection([pointFeature({ L01_001: "1101" })])],
    ["住所欠落", collection([pointFeature({ L01_025: "" })])],
  ])("%sは診断付きで失敗する", (_name, input) => {
    expect(() => extractResidentialPoints(input)).toThrow(/件|重複|不正|欠落/);
  });

  test("用途外の不正行は正常に除外する", () => {
    const points = extractResidentialPoints(
      collection([pointFeature({ L01_002: "005", L01_008: -5 })]),
    );
    expect(points).toEqual([]);
  });
});

describe("median / summarizeByCode", () => {
  test("奇数・偶数・1件・0件", () => {
    expect(median([90000, 1000000, 30000])).toBe(90000);
    expect(median([10000, 30000, 50000, 900000])).toBe(40000);
    expect(median([12345])).toBe(12345);
    expect(median([])).toBeNull();
  });

  test("行政区ごとに混ざらない", () => {
    const points = extractResidentialPoints(
      collection([
        pointFeature({ L01_008: 100000 }),
        pointFeature({ L01_003: "002", L01_008: 300000 }),
        pointFeature({ L01_001: "01102", L01_008: 50000 }),
      ]),
    );
    const summary = summarizeByCode(points);
    expect(summary.get("01101")).toEqual({ median: 200000, count: 2 });
    expect(summary.get("01102")).toEqual({ median: 50000, count: 1 });
  });
});

function boundary(code: string, name: string, ring: number[][]) {
  return {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [ring] },
    properties: {
      N03_001: "北海道",
      N03_003: null,
      N03_004: "札幌市",
      N03_005: name,
      N03_007: code,
    },
  };
}

describe("joinAreas", () => {
  test("同コードの離島を保持し、地価なしはnull、未結合を報告する", () => {
    const ringA = [
      [141, 43],
      [141.1, 43],
      [141.1, 43.1],
      [141, 43],
    ];
    const ringB = [
      [142, 44],
      [142.1, 44],
      [142.1, 44.1],
      [142, 44],
    ];
    const ringC = [
      [140, 42],
      [140.1, 42],
      [140.1, 42.1],
      [140, 42],
    ];
    const summaries = new Map([
      ["01101", { median: 230000, count: 26 }],
      ["99999", { median: 10000, count: 1 }],
    ]);
    const { areas, unmatchedCodes } = joinAreas(
      collection([
        boundary("01101", "中央区", ringA),
        boundary("01101", "中央区", ringB),
        boundary("01102", "北区", ringC),
      ]),
      summaries,
    );
    expect(areas.features).toHaveLength(2);
    const chuo = areas.features.find((f) => f.properties.code === "01101");
    expect(chuo?.properties).toEqual({
      code: "01101",
      name: "北海道札幌市中央区",
      median: 230000,
      count: 26,
    });
    expect(chuo?.geometry.type).toBe("MultiPolygon");
    if (chuo?.geometry.type === "MultiPolygon") {
      expect(chuo.geometry.coordinates).toHaveLength(2);
    }
    const kita = areas.features.find((f) => f.properties.code === "01102");
    expect(kita?.properties.median).toBeNull();
    expect(kita?.properties.count).toBe(0);
    expect(unmatchedCodes).toEqual(["99999"]);
  });
});

describe("buildPointsGeoJson", () => {
  test("propertiesはid/code/address/priceで数値は数値のまま", () => {
    const points = extractResidentialPoints(collection([pointFeature()]));
    const geojson = buildPointsGeoJson(points);
    expect(geojson.features[0]?.properties).toEqual({
      id: "01101-000-001",
      code: "01101",
      address: "北海道札幌市中央区大通西28丁目",
      price: 459000,
    });
    expect(geojson.features[0]?.geometry.coordinates).toEqual([141.32, 43.06]);
  });
});
