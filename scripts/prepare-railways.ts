import { readFile, writeFile, rename } from "node:fs/promises";
import {
  EXTRACTED_DIR,
  N02_URL,
  N02_ZIP,
  downloadIfMissing,
  verifySha,
  unzipFlat,
} from "./source-files.ts";
import { selectRailways } from "../src/lib/land-price/railways.ts";
import { services } from "../src/lib/land-price/railway-services.ts";
import { RAIL_VERSION } from "../src/lib/land-price/railway-format.ts";
import { isAreasCollection } from "../src/lib/land-price/collections.ts";
await downloadIfMissing(N02_URL, N02_ZIP);
await verifySha(N02_ZIP);
const files = ["N02-25_Station.geojson", "N02-25_RailroadSection.geojson"];
await unzipFlat(
  N02_ZIP,
  files.map((f) => "N02-25_GML/UTF-8/" + f),
  EXTRACTED_DIR,
);
const [stations, sections] = await Promise.all(
  files.map(async (f) => JSON.parse(await readFile(EXTRACTED_DIR + "/" + f, "utf8")).features),
);
const dir = "public/data/2026/";
const areas = JSON.parse(await readFile(dir + "areas.geojson", "utf8"));
if (!isAreasCollection(areas)) throw new Error("区域不正");
const ids = areas.features
  .flatMap(({ properties: p }) => (p.kind === "station" ? [p.stationId] : []))
  .sort();
// Plan 12: drawn routes are the fixed services set, independent of adopted stations.
const { lines, classes, audit } = selectRailways(ids, stations, sections, new Set(services.keys()));
const data = {
  type: "FeatureCollection",
  version: RAIL_VERSION,
  ids,
  features: lines.map((coordinates, i) => ({
    type: "Feature",
    properties: { railClass: classes[i] },
    geometry: { type: "LineString", coordinates },
  })),
};
const file = dir + "railways.geojson";
await writeFile(".data/railway-audit.json", JSON.stringify(audit, null, 2));
await writeFile(file + ".tmp", JSON.stringify(data));
await rename(file + ".tmp", file);
console.log({
  stations: ids.length,
  routes: audit.filter((r) => r.reason === "included").length,
  lines: lines.length,
});
