import { expect, test } from "vitest";
import { simplifyRail, selectRailways, longEnough, drawnStationIds } from "./railways";
import { services } from "./railway-services";
test("5m以内の中間点のみ省く", () => {
  const straight = [
    [139, 35],
    [139.1, 35.00001],
    [139.2, 35],
  ];
  expect(simplifyRail(straight)).toEqual([straight[0], straight[2]]);
  const bend = [
    [139, 35],
    [139.1, 35.001],
    [139.2, 35],
  ];
  expect(simplifyRail(bend)).toEqual(bend);
  expect(
    simplifyRail([
      [139, 35],
      [140, 35],
      [139, 35],
    ]),
  ).toHaveLength(3);
});
test("20km以上", () =>
  expect([19999.99, 20000, 20000.01].map(longEnough)).toEqual([false, true, true]));
test("対象駅の常磐新線と北総線を残し地下鉄と短距離線を除く", () => {
  const rows = [
    ["東京都", "12号線大江戸線"],
    ["北総鉄道", "北総線"],
    ["首都圏新都市鉄道", "常磐新線"],
    ["京王電鉄", "井の頭線"],
    ["他社", "北総線"],
  ].map(([operator, name], i) => ({
    properties: {
      N02_001: "12",
      N02_002: "5",
      N02_003: name,
      N02_004: operator,
      N02_005g: i === 4 ? "000002" : "000001",
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [139, 30 + i],
        [i === 3 ? 139.15 : 140, 30 + i],
      ],
    },
  }));
  const reverse = {
    ...rows[3],
    geometry: { type: "LineString", coordinates: [...rows[3].geometry.coordinates].reverse() },
  };
  expect(selectRailways(["000001"], rows, [...rows, reverse]).lines).toEqual([
    rows[1].geometry.coordinates,
    rows[2].geometry.coordinates,
  ]);
});
test("同一線は新幹線を優先し別会社の無料特急を区別", () => {
  const rows = [
    ["阪急電鉄", "京都線"],
    ["近畿日本鉄道", "京都線"],
    ["東海旅客鉄道", "東海道新幹線"],
  ].map(([operator, name], i) => ({
    properties: {
      N02_001: i === 2 ? "11" : "12",
      N02_002: i === 2 ? "1" : "4",
      N02_003: name,
      N02_004: operator,
      N02_005g: "000001",
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [139, 30 + i],
        [140, 30 + i],
      ],
    },
  }));
  const overlap = {
    ...rows[1],
    geometry: { type: "LineString", coordinates: [...rows[2].geometry.coordinates].reverse() },
  };
  expect(selectRailways(["000001"], rows, [...rows, overlap]).classes).toEqual([
    "regular",
    "limitedExpress",
    "shinkansen",
  ]);
});

test("描画路線の集合はservicesの199キーで固定される", () => {
  expect(services.size).toBe(199);
});
test("描画駅IDは路線キー完全一致の非JR駅だけ（同名駅・同名路線の別事業者は除く）", () => {
  const row = (
    n02_002: string,
    name: string,
    operator: string,
    id: string,
    stationName: string,
  ) => ({
    properties: {
      N02_001: "12",
      N02_002: n02_002,
      N02_003: name,
      N02_004: operator,
      N02_005g: id,
      N02_005: stationName,
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [139, 35],
        [140, 35],
      ],
    },
  });
  const rows = [
    row("4", "本線", "京阪電気鉄道", "007001", "淀屋橋"), // drawn (services has 京阪本線? no: name must match)
    row("4", "京阪本線", "京阪電気鉄道", "007002", "淀屋橋"),
    row("4", "京阪本線", "京阪電気鉄道", "007003", "難波"),
    row("5", "難波線", "南海電気鉄道", "007003", "難波"), // not in services
    row("4", "京阪本線", "他社", "007004", "淀屋橋"), // same route name, other operator
    row("2", "京阪本線", "京阪電気鉄道", "007005", "淀屋橋"), // JR division
    row("3", "京阪本線", "京阪電気鉄道", "007006", "淀屋橋"),
  ];
  expect([...drawnStationIds(rows)].sort()).toEqual(["007002", "007003"]);
});
test("固定キー指定時は採用駅の増減で描画路線が変わらず、欠落は失敗する", () => {
  const mk = (operator: string, name: string, id: string, lat: number) => ({
    properties: {
      N02_001: "12",
      N02_002: "5",
      N02_003: name,
      N02_004: operator,
      N02_005g: id,
    },
    geometry: {
      type: "LineString",
      coordinates: [
        [139, lat],
        [140, lat],
      ],
    },
  });
  const rows = [
    mk("北総鉄道", "北総線", "000001", 30),
    mk("首都圏新都市鉄道", "常磐新線", "000002", 31),
    mk("京王電鉄", "井の頭線", "000003", 32),
  ];
  const fixed = new Set([
    JSON.stringify(["12", "5", "北総線", "北総鉄道"]),
    JSON.stringify(["12", "5", "常磐新線", "首都圏新都市鉄道"]),
  ]);
  // adopted stations include 井の頭線 station, but fixed keys do not draw it
  const result = selectRailways(["000001", "000002", "000003"], rows, rows, fixed);
  expect(result.lines).toEqual([rows[0].geometry.coordinates, rows[1].geometry.coordinates]);
  // adopted stations shrink: still draws the fixed routes
  const shrunk = selectRailways(["000003"], rows, rows, fixed);
  expect(shrunk.lines).toEqual(result.lines);
  // missing fixed route sections fail
  expect(() => selectRailways(["000001"], rows, [rows[0]], fixed)).toThrow();
  // unknown adopted station still fails
  expect(() => selectRailways(["999999"], rows, rows, fixed)).toThrow();
});
