import type { Feature, MultiLineString, Polygon, MultiPolygon } from "geojson";
type Area = {
  geometry: Polygon | MultiPolygon;
  properties: { areaId: string; kind: string; code?: string };
  municipal?: number[];
};
function rings(g: Area["geometry"]) {
  return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
}

// Encode runs of shared edges by offset, so the browser uses the exact
// vertices of the displayed polygon without downloading duplicate lines.
export function markBorders(areas: Area[]) {
  const owners = new Map<string, { area: Area; edge: number }>();
  for (const a of areas) {
    if (a.properties.kind !== "outside") continue;
    a.municipal = [];
    let edge = 0;
    for (const ring of rings(a.geometry)) {
      for (let i = 1; i < ring.length; i++, edge++) {
        const x = String(ring[i - 1]),
          y = String(ring[i]);
        const key = x < y ? x + ";" + y : y + ";" + x;
        const prev = owners.get(key);
        if (!prev) owners.set(key, { area: a, edge });
        else if (
          prev.area !== a &&
          prev.area.properties.code!.slice(0, 2) === a.properties.code!.slice(0, 2)
        ) {
          prev.area.municipal!.push(prev.edge);
          a.municipal.push(edge);
        }
      }
    }
  }
  for (const a of areas) {
    if (!a.municipal) continue;
    const runs: number[] = [];
    for (const i of a.municipal.sort((x, y) => x - y)) {
      if (runs.at(-1) === i) runs[runs.length - 1]++;
      else runs.push(i, i + 1);
    }
    a.municipal = runs;
  }
}

export function borderFeatures(a: Area): Feature<MultiLineString>[] {
  if (a.properties.kind !== "outside") return [];
  const runs = a.municipal ?? [];
  const lines: number[][][][] = [[], []];
  let edge = 0,
    next = 0;
  for (const ring of rings(a.geometry)) {
    let last = -1;
    for (let i = 1; i < ring.length; i++, edge++) {
      if (edge === runs[next]) next++;
      const group = next % 2 === 1 ? 0 : 1;
      if (group !== last) lines[group].push([ring[i - 1]]);
      lines[group].at(-1)!.push(ring[i]);
      last = group;
    }
  }
  return lines.map((coordinates, i) => {
    const kind = i ? "prefecture" : "municipal";
    return {
      type: "Feature",
      id: kind + ":" + a.properties.areaId,
      properties: { kind },
      geometry: { type: "MultiLineString", coordinates },
    };
  });
}
