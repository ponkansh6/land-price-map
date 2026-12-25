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
