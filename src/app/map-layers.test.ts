import { expect, test } from "vitest";
import { buildMapStyle } from "./map-layers";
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
    expect.arrayContaining(["railway", "limitedExpress", "shinkansen", "prefecture-outline"]),
  );
});
test("各ズームで新幹線、特急、一般の順。県境は旧幅を維持", () => {
  const layers = buildMapStyle().layers;
  function widths(id: string) {
    const p = layers.find((l) => l.id === id)!.paint as Record<string, unknown>;
    return (p["line-width"] as number[]).filter((_, i) => i >= 4 && i % 2 === 0);
  }
  expect(widths("prefecture-outline")).toEqual([0.2, 0.7, 1.4]);
  expect(widths("areas-outline")).toEqual([0.16, 0.55, 1.1]);
  expect(widths("railway")).toEqual([0.45, 0.55, 0.7, 1, 1.6]);
  for (let i = 0; i < 5; i++) {
    expect(widths("shinkansen")[i]).toBeGreaterThan(widths("limitedExpress")[i]);
    expect(widths("limitedExpress")[i]).toBeGreaterThan(widths("railway")[i]);
  }
});
