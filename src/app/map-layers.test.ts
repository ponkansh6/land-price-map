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
  expect(widths("prefecture-outline")).toEqual([0.45, 1.2, 1.65]);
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

test("areasソースだけ再簡略化を止める（tolerance 0）", () => {
  const sources = buildMapStyle().sources as Record<string, Record<string, unknown>>;
  expect(sources.areas.tolerance).toBe(0);
  for (const id of ["railways", "points", "selection"]) {
    expect(sources[id]).not.toHaveProperty("tolerance");
  }
});

test("駅圏内県境は塗りの上・鉄道の下で駅圏外の県境と同じ太さ・濃さの実線", () => {
  const layers = buildMapStyle().layers;
  const ids = layers.map((l) => l.id);
  const zone = layers.find((l) => l.id === "zone-prefecture-outline")!;
  expect(ids.indexOf("zone-prefecture-outline-halo")).toBe(ids.indexOf("station-fill") + 1);
  expect(ids.indexOf("zone-prefecture-outline")).toBeLessThan(ids.indexOf("railway-casing"));
  expect(ids.indexOf("zone-prefecture-outline")).toBeLessThan(ids.indexOf("prefecture-outline"));
  expect(ids.indexOf("zone-prefecture-outline")).toBeLessThan(ids.indexOf("station-outline"));
  expect(ids.indexOf("zone-prefecture-outline")).toBeLessThan(ids.indexOf("points-circle"));
  expect(ids.indexOf("zone-prefecture-outline")).toBeLessThan(ids.indexOf("selection-fill"));
  expect(zone).toMatchObject({
    type: "line",
    source: "areas",
    filter: ["==", ["get", "kind"], "zone-prefecture"],
    layout: { "line-cap": "butt", "line-join": "round" },
  });
  const paint = zone.paint as Record<string, unknown>;
  expect(paint["line-color"]).toBe("#374151");
  expect(paint).not.toHaveProperty("line-dasharray");
  expect(paint["line-opacity"]).toBe(0.9);
  const existing = layers.find((l) => l.id === "prefecture-outline")!.paint as Record<
    string,
    unknown
  >;
  expect(paint["line-width"]).toEqual(existing["line-width"]);
  expect(existing["line-opacity"]).toBe(0.9);
});

test("駅圏内外の県境は低倍率で太くし、直下に本線より1.2px太い白縁を描く", () => {
  const { layers } = buildMapStyle();
  for (const kind of ["zone-prefecture", "prefecture"]) {
    const id = kind + "-outline";
    const index = layers.findIndex((layer) => layer.id === id);
    const line = layers[index];
    const halo = layers[index - 1];
    expect(line.paint).toMatchObject({
      "line-color": "#374151",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.45, 8, 1.2, 12, 1.65],
      "line-opacity": 0.9,
    });
    expect(halo).toMatchObject({
      id: id + "-halo",
      type: "line",
      source: "areas",
      filter: ["==", ["get", "kind"], kind],
      paint: {
        "line-color": "#ffffff",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          1.65,
          8,
          2.4,
          12,
          expect.closeTo(2.85),
        ],
        "line-opacity": 0.5,
      },
    });
  }
});
