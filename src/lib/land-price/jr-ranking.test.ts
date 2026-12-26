import { describe, expect, test } from "vitest";
import { nonJrPassengerTotals, rankJrStations } from "./jr-ranking";
import type { Station } from "./jr-stations";

function row(overrides: Record<string, unknown> = {}) {
  return {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [139, 35],
        [139.001, 35],
      ],
    },
    properties: {
      S12_001: "新宿",
      S12_001g: "003700",
      S12_005: 2,
      S12_058: 1,
      S12_059: 1,
      S12_061: 100,
      ...overrides,
    },
  };
}
function collection(features: unknown[]) {
  return { type: "FeatureCollection", features };
}
function station(id: string, name: string): Station {
  return { stationId: id, stationName: name, coordinates: [139, 35] };
}

describe("rankJrStations", () => {
  test("JRの代表・データあり行だけを合計し、私鉄・重複行・欠測行は足さない", () => {
    const input = collection([
      row(),
      row({ S12_005: 3, S12_061: 900 }),
      row({ S12_058: 0 }),
      row({ S12_059: 0, S12_061: 0 }),
      row({ S12_001: "池袋", S12_001g: "003701", S12_061: 50 }),
    ]);
    const { stations } = rankJrStations(
      input,
      [station("003700", "新宿"), station("003701", "池袋")],
      2,
    );
    expect(stations.map((s) => [s.rank, s.stationName, s.passengersPerDay])).toEqual([
      [1, "新宿", 100],
      [2, "池袋", 50],
    ]);
    expect(stations[0]?.passengerYear).toBe(2024);
    expect(stations[0]?.coordinates).toEqual([139, 35]);
  });

  test("別JR事業者の代表行は合計する（東京のJR東日本+JR東海型）", () => {
    const input = collection([
      row(),
      row({ S12_061: 40 }),
      row({ S12_001: "池袋", S12_001g: "003701", S12_061: 50 }),
    ]);
    const { stations } = rankJrStations(
      input,
      [station("003700", "新宿"), station("003701", "池袋")],
      2,
    );
    expect(stations[0]?.passengersPerDay).toBe(140);
  });

  test("非公開・0人だけの駅は候補外、同名でもIDが違えば別駅", () => {
    const input = collection([
      row({ S12_059: 0, S12_061: null }),
      row({ S12_001g: "000001", S12_061: 10 }),
      row({ S12_001g: "000002", S12_061: 20 }),
    ]);
    const { stations, stats } = rankJrStations(
      input,
      [station("000001", "新宿"), station("000002", "新宿")],
      2,
    );
    expect(stations.map((s) => s.stationId)).toEqual(["000002", "000001"]);
    expect(stats.jrGroups).toBe(2);
  });

  test("1000位同数はID昇順で決まり、入力順を逆にしても同じ", () => {
    const features = [];
    const stations: Station[] = [];
    for (let i = 1; i <= 1001; i++) {
      const id = String(i).padStart(6, "0");
      features.push(row({ S12_001: `駅${i}`, S12_001g: id, S12_061: 2000 - Math.min(i, 1000) }));
      stations.push(station(id, `駅${i}`));
    }
    const forward = rankJrStations(collection(features), stations).stations;
    const reversed = rankJrStations(
      collection([...features].reverse()),
      [...stations].reverse(),
    ).stations;
    expect(forward).toHaveLength(1000);
    expect(forward[999]?.stationId).toBe("001000");
    expect(forward.some((s) => s.stationId === "001001")).toBe(false);
    expect(reversed.map((s) => s.stationId)).toEqual(forward.map((s) => s.stationId));
  });

  test("候補が上限未満・N02結合漏れ・駅名不一致はIDを出して失敗する", () => {
    expect(() => rankJrStations(collection([row()]), [station("003700", "新宿")], 2)).toThrow(
      /候補|不足/,
    );
    expect(() =>
      rankJrStations(
        collection([row(), row({ S12_001: "池袋", S12_001g: "003701" })]),
        [station("003700", "新宿")],
        2,
      ),
    ).toThrow("003701");
    expect(() =>
      rankJrStations(
        collection([row(), row({ S12_001: "池袋", S12_001g: "003701" })]),
        [station("003700", "新宿"), station("003701", "目白")],
        2,
      ),
    ).toThrow("003701");
  });

  test("有効な正値行のID欠落・負数・小数は失敗し、欠測行のID欠落は許す", () => {
    expect(() => rankJrStations(collection([row({ S12_001g: null })]), [], 1)).toThrow();
    expect(() => rankJrStations(collection([row({ S12_061: -1 })]), [], 1)).toThrow();
    expect(() => rankJrStations(collection([row({ S12_061: 1.5 })]), [], 1)).toThrow();
    const { stations } = rankJrStations(
      collection([row({ S12_001g: null, S12_059: 0, S12_061: null }), row()]),
      [station("003700", "新宿")],
      1,
    );
    expect(stations).toHaveLength(1);
  });
});

describe("nonJrPassengerTotals", () => {
  test("非JR代表行を合算し、JR・非代表・欠測・0は足さない", () => {
    const input = collection([
      row({ S12_005: 3, S12_061: 4000 }),
      row({ S12_005: 4, S12_061: 3000 }),
      row({ S12_005: 2, S12_061: 9999 }),
      row({ S12_005: 5, S12_058: 0, S12_061: 9999 }),
      row({ S12_005: 5, S12_059: 0, S12_061: null }),
      row({ S12_001: "池袋", S12_001g: "003701", S12_005: 3, S12_061: 0 }),
    ]);
    const { totals } = nonJrPassengerTotals(input);
    expect(totals).toEqual([{ stationId: "003700", name: "新宿", passengers: 7000 }]);
  });

  test("未知の事業者区分は失敗する", () => {
    expect(() => nonJrPassengerTotals(collection([row({ S12_005: 9 })]))).toThrow(/S12_005/);
    expect(() => rankJrStations(collection([row({ S12_005: 9 })]), [], 1)).toThrow(/S12_005/);
  });
});
