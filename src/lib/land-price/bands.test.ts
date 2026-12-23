import { describe, expect, test } from "vitest";
import {
  PRICE_BANDS,
  areaFillColorExpression,
  bandForPrice,
  formatPrice,
  pointCircleColorExpression,
} from "./bands";

const expected: Array<[number, string, string]> = [
  [19999, "2未満", "#467BB5"],
  [20000, "2以上4未満", "#50B5B0"],
  [39999, "2以上4未満", "#50B5B0"],
  [40000, "4以上6未満", "#16883E"],
  [59999, "4以上6未満", "#16883E"],
  [60000, "6以上8未満", "#BDDB58"],
  [79999, "6以上8未満", "#BDDB58"],
  [80000, "8以上10未満", "#FFDF00"],
  [99999, "8以上10未満", "#FFDF00"],
  [100000, "10以上20未満", "#ED601A"],
  [199999, "10以上20未満", "#ED601A"],
  [200000, "20以上50未満", "#D83843"],
  [499999, "20以上50未満", "#D83843"],
  [500000, "50以上", "#9E0142"],
  [999999, "50以上", "#9E0142"],
  [1000000, "50以上", "#9E0142"],
];

describe("price bands", () => {
  test.each(expected)("%i円は「%s」%s", (price, label, color) => {
    expect(bandForPrice(price)?.label).toBe(label);
    expect(bandForPrice(price)?.color).toBe(color);
  });

  test("欠損は帯なし", () => {
    expect(bandForPrice(null)).toBeNull();
    expect(PRICE_BANDS).toHaveLength(8);
  });

  test("点のstep式は最安色から閾値昇順", () => {
    expect(pointCircleColorExpression()).toEqual([
      "step",
      ["get", "price"],
      "#467BB5",
      20000,
      "#50B5B0",
      40000,
      "#16883E",
      60000,
      "#BDDB58",
      80000,
      "#FFDF00",
      100000,
      "#ED601A",
      200000,
      "#D83843",
      500000,
      "#9E0142",
    ]);
  });

  test("面の式は欠損を先に灰色へ分岐する", () => {
    const expr = areaFillColorExpression();
    expect(expr[3]).toEqual([
      "step",
      ["get", "displayMedian"],
      ...pointCircleColorExpression().slice(2),
    ]);
    expect(expr[0]).toBe("case");
    expect(JSON.stringify(expr)).toContain("#D5DBD9");
    expect(JSON.stringify(expr)).toContain('"displayMedian"');
    expect(JSON.stringify(expr)).toContain('"displayCount"');
  });

  test("表示整形", () => {
    expect(formatPrice(230000)).toBe("230,000 円/㎡");
    expect(formatPrice(null)).toBe("データなし");
  });
});
