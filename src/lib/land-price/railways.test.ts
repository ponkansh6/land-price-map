import { expect, test } from "vitest";
import { simplifyRail, selectRailways, longEnough } from "./railways";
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
