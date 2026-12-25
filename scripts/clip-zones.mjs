import mapshaper from "mapshaper";
export async function clipZones(features, land) {
  async function run(input, op) {
    const out = await mapshaper.applyCommands(
      `-i zones.geojson -${op} land.geojson -o format=geojson out.geojson`,
      {
        "zones.geojson": JSON.stringify({ type: "FeatureCollection", features: input }),
        "land.geojson": JSON.stringify(land),
      },
    );
    const result = JSON.parse(out["out.geojson"]);
    if (result.type === "GeometryCollection" && result.geometries.length === 0) return new Map();
    return new Map(
      result.features.filter((f) => f.geometry).map((f) => [f.properties.areaId, f.geometry]),
    );
  }
  const sea = await run(features, "erase");
  const coastal = features.filter((f) => sea.has(f.properties.areaId));
  if (!coastal.length) return {};
  const fill = await run(coastal, "clip");
  const lines = coastal.map((f) => ({
    ...f,
    geometry: {
      type: "MultiLineString",
      coordinates:
        f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates.flat(),
    },
  }));
  const outline = await run(lines, "clip");
  return Object.fromEntries(
    coastal.map(({ properties: { areaId: id } }) => [
      id,
      { fill: fill.get(id) ?? null, outline: outline.get(id) ?? null },
    ]),
  );
}
