import type { Feature, MultiLineString, Polygon, MultiPolygon } from "geojson";
type Area = {
  geometry: Polygon | MultiPolygon;
  properties: { areaId: string; kind: string; code?: string };
  municipal?: number[];
  prefectural?: number[];
  zonePrefectureLines?: number[][][];
};
function rings(g: Area["geometry"]) {
  return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
}

// Encode runs of shared edges by offset, so the browser uses the exact
// vertices of the displayed polygon without downloading duplicate lines.
// Same-prefecture shared edges are municipal, cross-prefecture shared
// edges are prefectural; every other edge (coast, station-zone cut) is
// left unmarked and drawn as the remaining outline.
export function markBorders(areas: Area[]) {
  const owners = new Map<string, { area: Area; edge: number }>();
  for (const a of areas) {
    if (a.properties.kind !== "outside") continue;
    a.municipal = [];
    a.prefectural = [];
    let edge = 0;
    for (const ring of rings(a.geometry)) {
      for (let i = 1; i < ring.length; i++, edge++) {
        const x = String(ring[i - 1]),
          y = String(ring[i]);
        const key = x < y ? x + ";" + y : y + ";" + x;
        const prev = owners.get(key);
        if (!prev) owners.set(key, { area: a, edge });
        else if (prev.area !== a) {
          const field =
            prev.area.properties.code!.slice(0, 2) === a.properties.code!.slice(0, 2)
              ? "municipal"
              : "prefectural";
          prev.area[field]!.push(prev.edge);
          a[field]!.push(edge);
        }
      }
    }
  }
  for (const a of areas) {
    for (const field of ["municipal", "prefectural"] as const) {
      if (!a[field]) continue;
      const runs: number[] = [];
      for (const i of new Set(a[field].sort((x, y) => x - y))) {
        if (runs.at(-1) === i) runs[runs.length - 1]++;
        else runs.push(i, i + 1);
      }
      a[field] = runs;
    }
  }
}

export function borderFeatures(a: Area): Feature<MultiLineString>[] {
  if (a.properties.kind !== "outside") return [];
  const kinds = ["municipal", "prefecture", "other-outline"] as const;
  const lines: number[][][][] = [[], [], []];
  // Legacy data without a prefectural array keeps unclassified edges in
  // the remaining outline at the previous width.
  const marked = [a.municipal ?? [], a.prefectural ?? []];
  const cursors = [0, 0];
  let edge = 0;
  for (const ring of rings(a.geometry)) {
    let last = -1;
    for (let i = 1; i < ring.length; i++, edge++) {
      let group = 2;
      for (let g = 0; g < 2; g++) {
        if (edge === marked[g][cursors[g]]) cursors[g]++;
        if (cursors[g] % 2 === 1) group = g;
      }
      if (group !== last) lines[group].push([ring[i - 1]]);
      lines[group].at(-1)!.push(ring[i]);
      last = group;
    }
  }
  return lines.map((coordinates, i) => ({
    type: "Feature",
    id: kinds[i] + ":" + a.properties.areaId,
    properties: { kind: kinds[i] },
    geometry: { type: "MultiLineString", coordinates },
  }));
}

// Prefecture border inside a station/wide zone (plan 18). Registered from
// the start (possibly empty) so detail updates can replace it by id.
// No areaId property: clicks keep selecting the zone face underneath.
export function zonePrefectureFeature(
  a: Pick<Area, "properties" | "zonePrefectureLines">,
): Feature<MultiLineString> | null {
  if (a.zonePrefectureLines === undefined) return null;
  return {
    type: "Feature",
    id: "zone-prefecture:" + a.properties.areaId,
    properties: { kind: "zone-prefecture" },
    geometry: { type: "MultiLineString", coordinates: a.zonePrefectureLines },
  };
}
