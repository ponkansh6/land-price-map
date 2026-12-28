import { expect, test } from "vitest";
import { areaFillColorExpression } from "@/lib/land-price/bands";
import { buildMapStyle, INITIAL_BOUNDS } from "./map-layers";
test("全国表示から主要鉄道を描き外部背景を要求しない", () => {
  const style = buildMapStyle();
  expect(style.sources).not.toHaveProperty("gsi");
  const ids = style.layers.map((l) => l.id);
  expect(ids.indexOf("railway")).toBeGreaterThan(ids.indexOf("station-fill"));
  expect(ids.indexOf("railway")).toBeLessThan(ids.indexOf("areas-outline"));
  expect(style.layers.find((l) => l.id === "railway")).not.toHaveProperty("minzoom");
});
test("海色と3種類の鉄道、県境", () => {
  const layers = buildMapStyle().layers;
  expect(layers[0].paint).toMatchObject({ "background-color": "#c8e6f3" });
  expect(layers.map((l) => l.id)).toEqual(
    expect.arrayContaining([
      "railway",
      "limitedExpress",
      "shinkansen",
      "prefecture-outline",
      "other-outline",
    ]),
  );
});
test("各ズームで新幹線、特急、一般の順。県境だけ少し太くし残りの輪郭は旧幅", () => {
  const layers = buildMapStyle().layers;
  function widths(id: string) {
    const p = layers.find((l) => l.id === id)!.paint as Record<string, unknown>;
    return (p["line-width"] as number[]).filter((_, i) => i >= 4 && i % 2 === 0);
  }
  expect(widths("prefecture-outline")).toEqual([0.24, 0.82, 1.65]);
  expect(widths("other-outline")).toEqual([0.2, 0.7, 1.4]);
  expect(widths("areas-outline")).toEqual([0.12, 0.4, 0.8]);
  expect(widths("railway")).toEqual([0.45, 0.55, 0.7, 1, 1.6]);
  for (let i = 0; i < 5; i++) {
    expect(widths("shinkansen")[i]).toBeGreaterThan(widths("limitedExpress")[i]);
    expect(widths("limitedExpress")[i]).toBeGreaterThan(widths("railway")[i]);
  }
});
test("市境だけ淡くする", () => {
  const layers = buildMapStyle().layers;
  expect(layers.find((l) => l.id === "areas-outline")?.paint).toMatchObject({
    "line-opacity": 0.55,
  });
  expect(layers.find((l) => l.id === "prefecture-outline")?.paint).toMatchObject({
    "line-opacity": 0.9,
  });
  expect(layers.find((l) => l.id === "other-outline")?.paint).toMatchObject({
    "line-color": "#5b6b66",
    "line-opacity": 0.9,
  });
  expect(layers.find((l) => l.id === "other-outline")?.filter).toEqual([
    "==",
    ["get", "kind"],
    "other-outline",
  ]);
});
test("北海道から九州の本島を収める", () =>
  expect(INITIAL_BOUNDS).toEqual([
    [129.3, 30.8],
    [146.1, 45.7],
  ]));

test("区域3層は順序・source・filterを保ち事前合成色を不透明で塗る", () => {
  const style = buildMapStyle();
  const fills = style.layers.filter((l) => l.id.endsWith("-fill") && l.id !== "selection-fill");
  expect(fills.map((l) => l.id)).toEqual(["outside-fill", "wide-fill", "station-fill"]);
  for (const [i, kind] of ["outside", "wide", "station"].entries()) {
    expect(fills[i].source).toBe("areas");
    expect(fills[i].filter).toEqual(["==", ["get", "kind"], kind]);
    expect(fills[i].paint).toEqual({
      "fill-color": areaFillColorExpression(),
      "fill-opacity": 1,
    });
  }
  expect(style.layers[0].paint).toMatchObject({ "background-color": "#c8e6f3" });
  expect(style.layers.find((l) => l.id === "selection-fill")?.paint).toEqual({
    "fill-color": "#188467",
    "fill-opacity": 0.12,
  });
  const ids = style.layers.map((l) => l.id);
  expect(ids.indexOf("points-circle")).toBeGreaterThan(ids.indexOf("station-outline"));
  expect(ids.indexOf("selection-fill")).toBeGreaterThan(ids.indexOf("points-circle"));
});

test("areasソースだけ再簡略化の許容値を0.75pxにする", () => {
  const sources = buildMapStyle().sources as Record<string, Record<string, unknown>>;
  expect(sources.areas.tolerance).toBe(0.75);
  for (const id of ["railways", "points", "selection"]) {
    expect(sources[id]).not.toHaveProperty("tolerance");
  }
});
