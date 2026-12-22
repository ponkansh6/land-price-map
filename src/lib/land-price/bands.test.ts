import { describe, expect, test } from "vitest";
import {
  PRICE_BANDS,
  areaFillColorExpression,
  bandForPrice,
  formatPrice,
  pointCircleColorExpression,
} from "./bands";

const expected: Array<[number, string, string]> = [
  [29999, "3未満", "#2166AC"],
  [30000, "3以上5未満", "#67A9CF"],
  [49999, "3以上5未満", "#67A9CF"],
  [50000, "5以上10未満", "#66C2A5"],
  [99999, "5以上10未満", "#66C2A5"],
  [100000, "10以上20未満", "#FEE08B"],
  [199999, "10以上20未満", "#FEE08B"],
  [200000, "20以上50未満", "#FDAE61"],
  [499999, "20以上50未満", "#FDAE61"],
  [500000, "50以上100未満", "#F46D43"],
  [999999, "50以上100未満", "#F46D43"],
  [1000000, "100以上", "#9E0142"],
];

describe("price bands", () => {
  test.each(expected)("%i円は「%s」%s", (price, label, color) => {
    expect(bandForPrice(price)?.label).toBe(label);
    expect(bandForPrice(price)?.color).toBe(color);
  });

  test("欠損は帯なし", () => {
    expect(bandForPrice(null)).toBeNull();
    expect(PRICE_BANDS).toHaveLength(7);
  });

  test("点のstep式は最安色から閾値昇順", () => {
    expect(pointCircleColorExpression()).toEqual([
      "step",
      ["get", "price"],
      "#2166AC",
      30000,
      "#67A9CF",
      50000,
      "#66C2A5",
      100000,
      "#FEE08B",
      200000,
      "#FDAE61",
      500000,
      "#F46D43",
      1000000,
      "#9E0142",
    ]);
  });

  test("面の式は欠損を先に灰色へ分岐する", () => {
    const expr = areaFillColorExpression();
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
