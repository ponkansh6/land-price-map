export type Station = { stationId: string; stationName: string; coordinates: [number, number] };

/** N02_002: 1/2 = JR, 3/4/5 = non-JR (verified on N02-25). Unknown kinds are neither. */
export const JR_KINDS: ReadonlySet<string> = new Set(["1", "2"]);
export const NON_JR_KINDS: ReadonlySet<string> = new Set(["3", "4", "5"]);

export function extractJrStations(input: unknown): Station[] {
  return extractStations(input, JR_KINDS, "JR駅がありません");
}

export function extractNonJrStations(input: unknown): Station[] {
  return extractStations(input, NON_JR_KINDS, "非JR駅がありません");
}

function extractStations(
  input: unknown,
  kinds: ReadonlySet<string>,
  emptyMessage: string,
): Station[] {
  const collection = input as {
    type?: string;
    features?: Array<{
      properties: Record<string, string>;
      geometry: { type: string; coordinates: number[][] | number[][][] };
    }>;
  };
  if (collection?.type !== "FeatureCollection" || !Array.isArray(collection.features))
    throw new Error("不正な駅データ");
  const groups = new Map<
    string,
    {
      name: string;
      stations: Map<string, { lon: number; lat: number; length: number; shapes: Set<string> }>;
    }
  >();
  for (const feature of collection.features) {
    const p = feature.properties;
    if (!kinds.has(p.N02_002)) continue;
    const id = p.N02_005g,
      code = p.N02_005c,
      name = p.N02_005;
    if (!id || !code || !name || !["LineString", "MultiLineString"].includes(feature.geometry.type))
      throw new Error(`不正な駅データ ${id ?? ""}`);
    let group = groups.get(id);
    if (!group) {
      group = { name, stations: new Map() };
      groups.set(id, group);
    }
    if (group.name !== name) throw new Error(`駅名不一致 ${id}`);
    let station = group.stations.get(code);
    if (!station) {
      station = { lon: 0, lat: 0, length: 0, shapes: new Set() };
      group.stations.set(code, station);
    }
    const lines =
      feature.geometry.type === "LineString"
        ? [feature.geometry.coordinates as number[][]]
        : (feature.geometry.coordinates as number[][][]);
    for (const line of lines) {
      const forward = JSON.stringify(line),
        reverse = JSON.stringify([...line].reverse());
      const signature = forward < reverse ? forward : reverse;
      if (station.shapes.has(signature)) continue;
      station.shapes.add(signature);
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        if (
          a.length < 2 ||
          b.length < 2 ||
          !a.slice(0, 2).every(Number.isFinite) ||
          !b.slice(0, 2).every(Number.isFinite) ||
          Math.abs(a[0]) > 180 ||
          Math.abs(b[0]) > 180 ||
          Math.abs(a[1]) > 90 ||
          Math.abs(b[1]) > 90
        )
          throw new Error(`不正な駅座標 ${id}`);
        const weight = Math.hypot(
          (b[0] - a[0]) * Math.cos(((a[1] + b[1]) * Math.PI) / 360),
          b[1] - a[1],
        );
        station.length += weight;
        station.lon += ((a[0] + b[0]) / 2) * weight;
        station.lat += ((a[1] + b[1]) / 2) * weight;
      }
    }
  }
  if (!groups.size) throw new Error(emptyMessage);
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([stationId, group]) => {
      const points = [...group.stations.values()]
        .filter((station) => station.length > 0)
        .map(
          (station) =>
            [station.lon / station.length, station.lat / station.length] as [number, number],
        );
      if (!points.length) throw new Error(`駅の長さがゼロ ${stationId}`);
      return {
        stationId,
        stationName: group.name,
        coordinates: [
          points.reduce((a, p) => a + p[0], 0) / points.length,
          points.reduce((a, p) => a + p[1], 0) / points.length,
        ],
      };
    });
}
