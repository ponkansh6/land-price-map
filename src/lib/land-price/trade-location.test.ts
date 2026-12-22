import { describe, expect, it } from "vitest";
import { assignTrades, buildAddressIndex, parseIsjCsv, resolveDistrict } from "./trade-location";
import type { Trade } from "./trades";

const index = buildAddressIndex([
  { code: "13101", name: "神田錦町", coordinates: [139.758, 35.693] },
  { code: "13101", name: "内幸町一丁目", coordinates: [139.758, 35.671] },
  { code: "13101", name: "内幸町二丁目", coordinates: [139.754, 35.671] },
  { code: "13102", name: "神田錦町", coordinates: [139.8, 35.7] },
  { code: "13101", name: "一番町", coordinates: [139.74, 35.69] },
  { code: "13101", name: "重複町", coordinates: [139.7, 35.6] },
  { code: "13101", name: "重複町", coordinates: [139.71, 35.61] },
]);

describe("resolveDistrict", () => {
  it("完全一致を優先し同名異区を区別する", () => {
    expect(resolveDistrict(index, "13101", "神田錦町")).toEqual([139.758, 35.693]);
    expect(resolveDistrict(index, "13102", "神田錦町")).toEqual([139.8, 35.7]);
  });
  it("町名のみは丁目代表点の平均で近似する", () => {
    expect(resolveDistrict(index, "13101", "内幸町")).toEqual([139.756, 35.671]);
  });
  it("丁目指定を別丁目に落とさない", () => {
    expect(resolveDistrict(index, "13101", "内幸町三丁目")).toBeNull();
  });
  it("一番町の固有数字を消さない", () => {
    expect(resolveDistrict(index, "13101", "一番町")).toEqual([139.74, 35.69]);
  });
  it("曖昧な完全一致と未照合は未割当", () => {
    expect(resolveDistrict(index, "13101", "重複町")).toBeNull();
    expect(resolveDistrict(index, "13101", "存在しない町")).toBeNull();
  });
});

describe("parseIsjCsv", () => {
  it("市区町村コードと大字町丁目名と緯度経度を読む", () => {
    const text = [
      '"都道府県コード","都道府県名","市区町村コード","市区町村名","大字町丁目コード","大字町丁目名","緯度","経度"',
      '"13","東京都","13101","千代田区","131010001001","内幸町一丁目","35.670839","139.758119"',
    ].join("\n");
    expect(parseIsjCsv(text)).toEqual([
      { code: "13101", name: "内幸町一丁目", coordinates: [139.758119, 35.670839] },
    ]);
  });
});

describe("assignTrades", () => {
  const stations = [
    { stationId: "000001", stationName: "甲", coordinates: [139.758, 35.693] as [number, number] },
    { stationId: "000002", stationName: "乙", coordinates: [139.9, 35.8] as [number, number] },
  ];
  const trade = (district: string, code = "13101"): Trade => ({
    hash: district + code,
    code,
    district,
    period: 8105,
    year: 2026,
    quarter: 2,
    unitPrice: 100000,
  });
  it("最寄り駅へ一意割当し圏外と未照合を分ける", () => {
    const r = assignTrades(
      [trade("神田錦町"), trade("神田錦町", "13102"), trade("存在しない町")],
      index,
      stations,
    );
    expect(r.assigned).toHaveLength(1);
    expect(r.assigned[0].stationId).toBe("000001");
    expect(r.outsideZone).toBe(1);
    expect(r.unassignedByPrefecture).toEqual({ "13": 1 });
  });
});
