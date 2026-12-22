import { describe, expect, it } from "vitest";
import {
  adjustPrice,
  buildGrowthYear,
  chooseAdjustment,
  levelFactors,
  timeFactor,
  type GrowthTable,
} from "./trade-prices";

const table: GrowthTable = new Map([
  [2025, { byMunicipality: new Map([["13101", 10]]), byPrefecture: new Map([["13", 5]]) }],
  [2026, { byMunicipality: new Map([["13101", -5]]), byPrefecture: new Map([["13", 2]]) }],
]);

describe("timeFactor", () => {
  it("年をまたぐ複利: 10万円で+10%の翌年-5%なら104,500円", () => {
    const { factor, missing } = timeFactor(table, "13101", 2024);
    expect(missing).toBe(false);
    expect(adjustPrice(100000, factor)).toBe(104500);
  });
  it("同年取引は係数1", () => {
    expect(timeFactor(table, "13101", 2026)).toEqual({ factor: 1, missing: false });
  });
  it("市区町村不足は都道府県で代替する", () => {
    const { factor } = timeFactor(table, "13102", 2025);
    expect(adjustPrice(100000, factor)).toBe(102000);
  });
  it("係数欠損は全体を1として記録する", () => {
    expect(timeFactor(table, "01101", 2024)).toEqual({ factor: 1, missing: true });
    expect(timeFactor(table, "13101", 2020)).toEqual({ factor: 1, missing: true });
  });
});

describe("buildGrowthYear", () => {
  it("継続地点10件以上の地域だけ中央値を出す", () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => ({ code: "13101", rate: i })),
      ...Array.from({ length: 9 }, () => ({ code: "13102", rate: 50 })),
    ];
    const g = buildGrowthYear(rows);
    expect(g.byMunicipality.get("13101")).toBe(4.5);
    expect(g.byMunicipality.has("13102")).toBe(false);
    expect(g.byPrefecture.get("13")).toBe(9);
  });
});

describe("levelFactors", () => {
  it("学習駅10駅未満の県は係数なし（=1扱い）", () => {
    const few = Array.from({ length: 9 }, () => ({
      prefecture: "13",
      publicMedian: 200000,
      tradeMedianB: 100000,
    }));
    expect(levelFactors(few).has("13")).toBe(false);
    const enough = [...few, { prefecture: "13", publicMedian: 300000, tradeMedianB: 100000 }];
    expect(levelFactors(enough).get("13")).toBe(2);
  });
});

describe("chooseAdjustment", () => {
  const ev = (stations: number, medianError: number, p90Error: number) => ({
    stations,
    cases: stations * 3,
    medianError,
    p90Error,
    missingFactors: 0,
  });
  it("改善が1ポイント未満なら無補正、Cは現採用案と比較する", () => {
    expect(chooseAdjustment(ev(40, 0.12, 0.3), ev(40, 0.111, 0.29), ev(40, 0.105, 0.29))).toBe(
      "time-level",
    );
    expect(chooseAdjustment(ev(40, 0.12, 0.3), ev(40, 0.111, 0.29), ev(40, 0.111, 0.29))).toBe(
      "raw",
    );
  });
  it("評価駅30未満・p90悪化では採用しない", () => {
    expect(chooseAdjustment(ev(20, 0.12, 0.3), ev(20, 0.05, 0.2), ev(20, 0.04, 0.2))).toBe("raw");
    expect(chooseAdjustment(ev(40, 0.12, 0.3), ev(40, 0.05, 0.31), ev(40, 0.04, 0.32))).toBe("raw");
  });
  it("B採用後にCを順に比較する", () => {
    expect(chooseAdjustment(ev(40, 0.12, 0.3), ev(40, 0.1, 0.29), ev(40, 0.095, 0.28))).toBe(
      "time",
    );
  });
});
