import { expect, test } from "vitest";
import { cutMunicipalities, parseMunicipalities, snapMultiPolygon } from "./municipalities";

function feature(props: Record<string, unknown>, geometry: unknown) {
  return { type: "Feature", properties: props, geometry };
}
const ring = [
  [139, 35],
  [139.1, 35],
  [139.1, 35.1],
  [139, 35.1],
  [139, 35],
];
const island = [
  [140, 36],
  [140.1, 36],
  [140.1, 36.1],
  [140, 36.1],
  [140, 36],
];

test("先頭0のコードと表示名を組み立て、コード順に並べる", () => {
  const munis = parseMunicipalities({
    type: "FeatureCollection",
    features: [
      feature(
        {
          N03_001: "北海道",
          N03_003: null,
          N03_004: "札幌市",
          N03_005: "中央区",
          N03_007: "01101",
        },
        { type: "Polygon", coordinates: [ring] },
      ),
      feature(
        {
          N03_001: "北海道",
          N03_003: "石狩郡",
          N03_004: "当別町",
          N03_005: null,
          N03_007: "01303",
        },
        { type: "MultiPolygon", coordinates: [[ring], [island]] },
      ),
    ],
  });
  expect(munis.map((m) => [m.code, m.name])).toEqual([
    ["01101", "北海道札幌市中央区"],
    ["01303", "北海道石狩郡当別町"],
  ]);
  expect(munis[1]?.geometry.type).toBe("MultiPolygon");
  if (munis[1]?.geometry.type === "MultiPolygon") {
    expect(munis[1].geometry.coordinates).toHaveLength(2);
  }
});

test("コード欠落・重複・壊れた形状は理由付きで失敗する", () => {
  const base = { N03_001: "北海道", N03_004: "札幌市", N03_005: "中央区" };
  expect(() =>
    parseMunicipalities({
      type: "FeatureCollection",
      features: [feature({ ...base, N03_007: "" }, { type: "Polygon", coordinates: [ring] })],
    }),
  ).toThrow();
  expect(() =>
    parseMunicipalities({
      type: "FeatureCollection",
      features: [
        feature({ ...base, N03_007: "01101" }, { type: "Polygon", coordinates: [ring] }),
        feature({ ...base, N03_007: "01101" }, { type: "Polygon", coordinates: [island] }),
      ],
    }),
  ).toThrow("01101");
  expect(() =>
    parseMunicipalities({
      type: "FeatureCollection",
      features: [feature({ ...base, N03_007: "01101" }, { type: "Point", coordinates: [139, 35] })],
    }),
  ).toThrow("01101");
});

test("駅面を切り抜くと穴になり、境界をまたぐ駅は両自治体から消える", () => {
  const munis = parseMunicipalities({
    type: "FeatureCollection",
    features: [
      feature(
        { N03_001: "A県", N03_004: "A市", N03_007: "00001" },
        {
          type: "Polygon",
          coordinates: [
            [
              [139, 35],
              [139.05, 35],
              [139.05, 35.1],
              [139, 35.1],
              [139, 35],
            ],
          ],
        },
      ),
      feature(
        { N03_001: "B県", N03_004: "B市", N03_007: "00002" },
        {
          type: "Polygon",
          coordinates: [
            [
              [139.05, 35],
              [139.1, 35],
              [139.1, 35.1],
              [139.05, 35.1],
              [139.05, 35],
            ],
          ],
        },
      ),
    ],
  });
  const stationRing: [number, number][] = [
    [139.04, 35.04],
    [139.06, 35.04],
    [139.06, 35.06],
    [139.04, 35.06],
    [139.04, 35.04],
  ];
  const cut = cutMunicipalities(munis, [
    { areaId: "station:000001", geometry: { type: "Polygon", coordinates: [stationRing] } },
  ]);
  expect(cut.kept).toHaveLength(2);
  expect(cut.omitted).toEqual([]);
  for (const m of cut.kept) {
    expect(m.geometry.type).toBe("MultiPolygon");
    if (m.geometry.type === "MultiPolygon") {
      const rings = m.geometry.coordinates.flat();
      // 境界をまたぐ切り抜きは凹み（頂点増）になる
      expect(rings[0]?.length).toBeGreaterThan(5);
    }
  }
  const untouched = cutMunicipalities(munis, [
    {
      areaId: "station:000009",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [141, 38],
            [141.01, 38],
            [141.01, 38.01],
            [141, 38.01],
            [141, 38],
          ],
        ],
      },
    },
  ]);
  expect(untouched.kept[0]?.geometry).toEqual(munis[0]?.geometry);
});

test("閉じていない行政界リングを拒否する", () => {
  expect(() =>
    parseMunicipalities({
      type: "FeatureCollection",
      features: [
        feature(
          { N03_007: "01101", N03_001: "北海道" },
          {
            type: "Polygon",
            coordinates: [ring.slice(0, -1)],
          },
        ),
      ],
    }),
  ).toThrow(/形状.*01101/);
});

test("snapMultiPolygonは座標を丸め、退化した環を落とす", () => {
  const snapped = snapMultiPolygon([
    [
      [
        [139.123456789, 35.0],
        [139.123456789, 35.0],
        [139.2, 35.0],
        [139.2, 35.1],
        [139.123456789, 35.0],
      ],
    ],
    [
      [
        [139.0, 35.0],
        [139.0, 35.0],
        [139.0, 35.0],
      ],
    ],
  ]);
  expect(snapped).toHaveLength(1);
  expect(snapped[0]?.[0]?.[0]).toEqual([139.1234568, 35]);
  expect(snapped[0]?.[0]).toHaveLength(4);
});
