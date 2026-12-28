import { expect, test } from "vitest";
import type { Polygon, MultiPolygon } from "geojson";
import { overviewShapes, trimMergedFill } from "./display-geometry";

function polygon(...points: number[][]): Polygon {
  return { type: "Polygon", coordinates: [[...points, points[0]]] };
}

test("昭和区の丸めで折り返す細い突起を除き、通常の頂点と原本は保つ", () => {
  const tip = [136.92601172490478, 35.15332730602469];
  const source = polygon(
    [136.92013822619103, 35.139930019643145],
    [136.9219327944364, 35.145223384356974],
    [136.92129284251243, 35.146495162054926],
    tip,
    [136.92128089652567, 35.146479101221196],
    [136.918175, 35.14614254],
    [136.91476248, 35.14651233],
  );
  const [result] = overviewShapes([{ source, coarse: source, points: [] }]);
  expect(result.coordinates[0]).toEqual(source.coordinates[0].filter((p) => p !== tip));
  expect(source.coordinates[0]).toContain(tip);
});

test("固定面の共有頂点を逆向きにも残し、共有しない辺は簡略化する", () => {
  const v = [136.92058739901282, 35.142738843183245],
    a = [136.92013822619103, 35.139930019643145],
    b = [136.92183919002494, 35.14522682729508];
  const left = [136.91, 35.14],
    top = [136.91, 35.15];
  const source = polygon(left, a, v, b, top, [136.9101, 35.145]);
  const fixed = polygon(b, v, a, [136.94, 35.14]);
  const [result, other] = overviewShapes([
    { source, coarse: polygon(left, a, b, top), points: [] },
    { source: fixed, coarse: null, points: [] },
  ]);
  expect(result).toEqual(polygon(left, a, v, b, top));
  expect(other).toEqual(fixed);
});

test("地点が簡略化で外れるときは隣の面も同じ共有辺を使う", () => {
  const a = [136, 35],
    b = [136, 35.02],
    v = [136.001, 35.01];
  const left = polygon([135.98, 35], a, v, b, [135.98, 35.02]);
  const right = polygon(b, v, a, [136.02, 35], [136.02, 35.02]);
  const [l, r] = overviewShapes([
    {
      source: left,
      coarse: polygon([135.98, 35], a, b, [135.98, 35.02]),
      points: [[136.0005, 35.01]],
    },
    { source: right, coarse: polygon(b, a, [136.02, 35], [136.02, 35.02]), points: [] },
  ]);
  expect(l).toEqual(left);
  expect(r).toEqual(right);
});

test("隣の頂点が同じ座標でも、概要で消えた丸め幅未満の細片を復元しない", () => {
  const outer = polygon([136, 35], [136.02, 35], [136, 35.01]);
  const sliver = polygon([136.02, 35], [136.020001, 35], [136.03, 35.01]);
  const [shape] = overviewShapes([
    {
      source: { type: "MultiPolygon", coordinates: [outer.coordinates, sliver.coordinates] },
      coarse: outer,
      points: [],
    },
  ]);
  expect(shape.coordinates).toEqual([outer.coordinates]);
});

test("固定面の辺の途中で隣接先が変わる三重点を落とさない", () => {
  const a = [136, 35],
    b = [136.02, 35],
    v = [136.0001, 35],
    tip = [136, 35.01];
  const south = polygon(a, [136, 34.98], b);
  const north = polygon(tip, v, b, [136.02, 35.01]);
  const west = polygon(a, v, tip, [135.99, 35.01]);
  const [, n, w] = overviewShapes([
    { source: south, coarse: null, points: [] },
    { source: north, coarse: polygon(tip, b, [136.02, 35.01]), points: [] },
    { source: west, coarse: polygon(a, tip, [135.99, 35.01]), points: [] },
  ]);
  expect(n).toEqual(north);
  expect(w).toEqual(west);
});

test("統合済み広域駅圏の塗りに残る幅数cmの折り返しを閉環位置でも除く", () => {
  const tip = [136.9667621, 35.1494816];
  const a = [136.9772143, 35.1482764],
    b = [136.9772058, 35.1482777];
  const part = polygon(
    tip,
    a,
    [136.9780776, 35.1446447],
    [136.9879504, 35.1401038],
    [136.9797109, 35.1515334],
    b,
  );
  const shape: MultiPolygon = { type: "MultiPolygon", coordinates: [part.coordinates] };
  const result = trimMergedFill(shape);
  expect(result.coordinates[0][0]).toEqual([...part.coordinates[0].slice(1, -1), a]);
  expect(shape.coordinates[0][0][0]).toBe(tip);
});
