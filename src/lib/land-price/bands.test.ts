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

  test("面の式は欠損を先に分岐し、区域専用の事前合成色を使う", () => {
    // 期待色は計画15第3節の表（元色を海色 #c8e6f3 に不透明度0.68で合成）。
    // 製品の変換関数からは作らない。
    expect(areaFillColorExpression()).toEqual([
      "case",
      ["any", ["==", ["get", "displayCount"], 0], ["==", ["get", "displayMedian"], null]],
      "#D1DFE1",
      [
        "step",
        ["get", "displayMedian"],
        "#709DC9",
        20000,
        "#76C5C5",
        40000,
        "#4FA678",
        60000,
        "#C1DF8A",
        80000,
        "#EDE14E",
        100000,
        "#E18B5F",
        200000,
        "#D3707B",
        500000,
        "#AB4A7B",
      ],
    ]);
  });

  test("表示整形", () => {
    expect(formatPrice(230000)).toBe("230,000 円/㎡");
    expect(formatPrice(null)).toBe("データなし");
  });
});
