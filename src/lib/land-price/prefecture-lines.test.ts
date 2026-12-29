import { expect, test } from "vitest";
import { extractPrefectureLines } from "./prefecture-lines";

const rect = (code: string, x0: number, x1: number, y0 = 0, y1 = 1) => ({
  code,
  geometry: {
    type: "Polygon" as const,
    coordinates: [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ],
  },
});

test("左右の県が共有する逆向きの1辺が1本だけ出る。同県・海岸・点接触は0本", () => {
  const { lines, ambiguous } = extractPrefectureLines([
    rect("12101", 0, 1),
    rect("12102", 1, 2),
    rect("13101", 2, 3),
    // 点接触のみ（13101の右上角に触れる別県）
    rect("14101", 3, 4, 1, 2),
  ]);
  expect(ambiguous).toEqual([]);
  expect(lines).toEqual([
    {
      prefectures: ["12", "13"],
      coordinates: [
        [2, 0],
        [2, 1],
      ],
    },
  ]);
});

test("片側に中間頂点があっても共有辺の全長が1本で残る", () => {
  const left = rect("13101", 0, 1);
  const right = {
    code: "14101",
    geometry: {
      type: "Polygon" as const,
      coordinates: [
        [
          [1, 0],
          [2, 0],
          [2, 1],
          [1, 1],
          [1, 0.5],
          [1, 0],
        ],
      ],
    },
  };
  const { lines } = extractPrefectureLines([left, right]);
  expect(lines).toEqual([
    {
      prefectures: ["13", "14"],
      coordinates: [
        [1, 0],
        [1, 0.5],
        [1, 1],
      ],
    },
  ]);
});

import { clipPrefectureLines } from "./prefecture-lines";

test("両端が圏外の県境線から駅面の内部区間だけが残る", () => {
  const result = clipPrefectureLines(
    [
      {
        prefectures: ["13", "14"],
        coordinates: [
          [139.5, 34],
          [139.5, 37],
        ],
      },
    ],
    [
      {
        areaId: "station:000001",
        kind: "station",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [139, 35],
              [140, 35],
              [140, 36],
              [139, 36],
              [139, 35],
            ],
          ],
        },
      },
    ],
  );
  expect(result.get("station:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 36],
    ],
  ]);
});

const face = (areaId: string, kind: string, coordinates: number[][][]) => ({
  areaId,
  kind,
  geometry: { type: "Polygon" as const, coordinates },
});
const box = (x0: number, x1: number, y0: number, y1: number) => [
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ],
];
const vline = (x: number, y0 = 34, y1 = 37) => ({
  prefectures: ["13", "14"] as [string, string],
  coordinates: [
    [x, y0],
    [x, y1],
  ],
});
const totalLength = (lines: number[][][] | undefined) =>
  (lines ?? []).reduce(
    (sum, line) =>
      sum +
      line.reduce(
        (s, p, i) => (i ? s + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : s),
        0,
      ),
    0,
  );

test("穴を横断すると2区間になり、接線・外周共線は出力しない", () => {
  const withHole = face("station:000001", "station", [
    ...box(139, 140, 35, 36),
    [
      [139.4, 35.4],
      [139.6, 35.4],
      [139.6, 35.6],
      [139.4, 35.6],
      [139.4, 35.4],
    ],
  ]);
  const result = clipPrefectureLines([vline(139.5)], [withHole]);
  expect(result.get("station:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 35.4],
    ],
    [
      [139.5, 35.6],
      [139.5, 36],
    ],
  ]);
  expect(totalLength(result.get("station:000001"))).toBeCloseTo(0.8, 9);
  const plain = face("station:000001", "station", box(139, 140, 35, 36));
  const tangent = {
    prefectures: ["13", "14"] as [string, string],
    coordinates: [
      [138.5, 36],
      [140.5, 36],
    ],
  };
  expect(clipPrefectureLines([tangent], [plain]).size).toBe(0);
});

test("頂点通過・飛び地・fill=null・駅圏外を扱う", () => {
  const diamond = face("station:000001", "station", [
    [
      [139, 35],
      [140, 36],
      [139, 37],
      [138, 36],
      [139, 35],
    ],
  ]);
  expect(clipPrefectureLines([vline(139)], [diamond]).get("station:000001")).toEqual([
    [
      [139, 35],
      [139, 37],
    ],
  ]);
  const exclave = {
    areaId: "wide:000001",
    kind: "wide",
    geometry: {
      type: "MultiPolygon" as const,
      coordinates: [box(139, 140, 35, 36), box(139, 140, 36.5, 37.5)],
    },
  };
  expect(clipPrefectureLines([vline(139.5, 34, 38)], [exclave]).get("wide:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 36],
    ],
    [
      [139.5, 36.5],
      [139.5, 37.5],
    ],
  ]);
  expect(
    clipPrefectureLines(
      [vline(139.5)],
      [
        { areaId: "station:000002", kind: "station", geometry: null },
        face("outside:13101", "outside", box(139, 140, 35, 36)),
      ],
    ).size,
  ).toBe(0);
});

test("重なる面では同じ区間を二重に描かず駅圏を優先する", () => {
  const station = face("station:000001", "station", box(139, 140, 35, 36));
  const wide = face("wide:000001", "wide", box(139, 141, 35, 36));
  const result = clipPrefectureLines([vline(139.5), vline(140.5)], [wide, station]);
  expect(result.get("station:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 36],
    ],
  ]);
  expect(result.get("wide:000001")).toEqual([
    [
      [140.5, 35],
      [140.5, 36],
    ],
  ]);
  expect(
    totalLength(result.get("station:000001")) + totalLength(result.get("wide:000001")),
  ).toBeCloseTo(2, 9);
});

test("閉環と極短区間を扱う", () => {
  const plain = face("station:000001", "station", box(139, 140, 35, 36));
  const loop = {
    prefectures: ["13", "14"] as [string, string],
    coordinates: [
      [139.4, 35.4],
      [139.6, 35.4],
      [139.6, 35.6],
      [139.4, 35.6],
      [139.4, 35.4],
    ],
  };
  expect(clipPrefectureLines([loop], [plain]).get("station:000001")).toEqual([loop.coordinates]);
  const tiny = {
    prefectures: ["13", "14"] as [string, string],
    coordinates: [
      [139.5, 35.5],
      [139.5, 35.50000001],
    ],
  };
  expect(clipPrefectureLines([tiny], [plain]).size).toBe(0);
});

test("端点でつながる区間は1本に結合する", () => {
  const plain = face("station:000001", "station", box(139, 140, 35, 36));
  const lines = [
    {
      prefectures: ["13", "14"] as [string, string],
      coordinates: [
        [139.5, 34],
        [139.5, 35.5],
      ],
    },
    {
      prefectures: ["13", "14"] as [string, string],
      coordinates: [
        [139.5, 35.5],
        [139.6, 37],
      ],
    },
  ];
  expect(clipPrefectureLines(lines, [plain]).get("station:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 35.5],
      [139.5333333, 36],
    ],
  ]);
});

test("三重点で接する別県ペアの区間は結合しない", () => {
  const plain = face("station:000001", "station", box(139, 140, 35, 36));
  const lines = [
    {
      prefectures: ["13", "14"] as [string, string],
      coordinates: [
        [139.5, 34],
        [139.5, 35.5],
      ],
    },
    {
      prefectures: ["14", "15"] as [string, string],
      coordinates: [
        [139.5, 35.5],
        [140.5, 35.5],
      ],
    },
  ];
  expect(clipPrefectureLines(lines, [plain]).get("station:000001")).toEqual([
    [
      [139.5, 35],
      [139.5, 35.5],
    ],
    [
      [139.5, 35.5],
      [140, 35.5],
    ],
  ]);
});

import { readPrefectureLines } from "./prefecture-lines";
test("県境線ファイルの欠落・不正・空は生成コマンドを示して失敗する", () => {
  for (const bad of [
    null,
    {},
    { lines: [] },
    {
      lines: [
        {
          prefectures: ["13"],
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    },
    {
      lines: [
        {
          prefectures: ["14", "13"],
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    },
  ])
    expect(() => readPrefectureLines(bad)).toThrow("pnpm data:prepare-prefecture-lines");
  expect(
    readPrefectureLines({
      lines: [
        {
          prefectures: ["13", "14"],
          coordinates: [
            [139.5, 35],
            [139.5, 36],
          ],
        },
      ],
    }),
  ).toHaveLength(1);
});
