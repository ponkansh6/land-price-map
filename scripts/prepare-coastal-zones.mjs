import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import mapshaper from "mapshaper";
import { clipZones } from "./clip-zones.mjs";
import { verifySha, N03_ZIP, unzipFlat, EXTRACTED_DIR } from "./source-files.ts";
await verifySha(N03_ZIP);
await unzipFlat(
  N03_ZIP,
  ["shp", "shx", "dbf", "prj", "cpg"].map((ext) => "N03-20260101." + ext),
  EXTRACTED_DIR,
);
const out = await mapshaper.applyCommands(
  `-i ${EXTRACTED_DIR}/N03-20260101.shp -simplify 0.5% keep-shapes -dissolve N03_007 -clean only-arcs snap-interval=0.0001 -dissolve -o format=geojson precision=0.0001 land.geojson`,
);
const land = JSON.parse(out["land.geojson"]).geometries[0];
land.coordinates = land.coordinates.map(([outer]) => [outer]);
const input = await readFile("public/data/2026/areas.geojson");
const zones = await clipZones(
  JSON.parse(input).features.filter((f) => f.properties.kind !== "outside"),
  land,
);
console.log(Object.keys(zones).length);
await writeFile(
  "data/coastal-zones.json",
  JSON.stringify({ hash: createHash("sha256").update(input).digest("hex"), zones }) + "\n",
);
