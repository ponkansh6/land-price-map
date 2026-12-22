import { describe, expect, it } from "vitest";
import { parseTradesCsv } from "./trades";

const HEADER =
  '"種類","価格情報区分","地域","市区町村コード","都道府県名","市区町村名","地区名","最寄駅：名称","最寄駅：距離（分）","取引価格（総額）","坪単価","面積（㎡）","取引価格（㎡単価）","土地の形状","間口","今後の利用目的","前面道路：方位","前面道路：種類","前面道路：幅員（ｍ）","都市計画","建ぺい率（％）","容積率（％）","取引時期","取引の事情等"';
const row = (over: Record<number, string> = {}) => {
  const cells = [
    "宅地(土地)",
    "不動産取引価格情報",
    "住宅地",
    "13101",
    "東京都",
    "千代田区",
    "神田錦町",
    "淡路町",
    "5",
    "130000000",
    "5800000",
    "75",
    "1800000",
    "長方形",
    "4.5",
    "住宅",
    "北",
    "区道",
    "6",
    "商業",
    "80",
    "600",
    "2026年第2四半期",
    "",
  ];
  for (const [i, v] of Object.entries(over)) cells[Number(i)] = v;
  return cells.map((c) => `"${c}"`).join(",");
};

describe("parseTradesCsv", () => {
  it("適格行を取り込み先頭0のコードを保つ", () => {
    const r = parseTradesCsv([HEADER, row({ 3: "01101" })].join("\n"));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].code).toBe("01101");
    expect(r.trades[0].unitPrice).toBe(1800000);
    expect(r.trades[0].period).toBe(2026 * 4 + 1);
  });
  it("全角括弧の種類もNFKCで一致する", () => {
    const r = parseTradesCsv([HEADER, row({ 0: "宅地（土地）" })].join("\n"));
    expect(r.trades).toHaveLength(1);
  });
  it("建物付き・商業地・単価空欄・事情あり・成約価格を除外し理由を数える", () => {
    const r = parseTradesCsv(
      [
        HEADER,
        row({ 0: "宅地(土地と建物)" }),
        row({ 2: "商業地" }),
        row({ 12: "" }),
        row({ 23: "関係者間取引" }),
        row({ 1: "成約価格情報" }),
      ].join("\n"),
    );
    expect(r.trades).toHaveLength(0);
    expect(r.excluded).toEqual({
      種類: 1,
      地域: 1,
      単価: 1,
      取引の事情等: 1,
      価格情報区分: 1,
    });
  });
  it("完全一致は1件にまとめ、別面積の同額取引は残す", () => {
    const r = parseTradesCsv([HEADER, row(), row(), row({ 11: "80" })].join("\n"));
    expect(r.trades).toHaveLength(2);
    expect(r.excluded["完全一致の重複"]).toBe(1);
  });
  it("必須列がなければ停止する", () => {
    expect(() => parseTradesCsv('"種類"\n"宅地(土地)"')).toThrow("必須列");
  });
  it("正常な0件はエラーではない", () => {
    const r = parseTradesCsv(HEADER);
    expect(r.total).toBe(0);
    expect(r.trades).toHaveLength(0);
  });
});
