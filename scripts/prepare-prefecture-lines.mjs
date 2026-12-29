import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import mapshaper from "mapshaper";
import { parseMunicipalities } from "../src/lib/land-price/municipalities.ts";
import { extractPrefectureLines } from "../src/lib/land-price/prefecture-lines.ts";
import { EXTRACTED_DIR, N03_ZIP, unzipFlat, verifySha } from "./source-files.ts";

// Plan 18: save prefecture borders before station zones are cut out of the
// municipalities, using the same N03 simplification as prepare-data.ts.
// Normal dev/build only read the tracked data/prefecture-lines.json.
await verifySha(N03_ZIP);
await unzipFlat(
  N03_ZIP,
  ["shp", "shx", "dbf", "prj", "cpg"].map((ext) => "N03-20260101." + ext),
  EXTRACTED_DIR,
);
const out = await mapshaper.applyCommands(
  `-i ${EXTRACTED_DIR}/N03-20260101.shp -simplify 0.5% keep-shapes ` +
    `-filter-fields N03_001,N03_003,N03_004,N03_005,N03_007 ` +
    `-dissolve N03_007 copy-fields=N03_001,N03_003,N03_004,N03_005 ` +
    `-clean only-arcs snap-interval=0.0001 -o format=geojson precision=0.0001 simplified.geojson`,
);
const municipalities = parseMunicipalities(JSON.parse(out["simplified.geojson"]));
const { lines, ambiguous } = extractPrefectureLines(municipalities);
if (!lines.length) throw new Error("県境線を抽出できませんでした");
const inputSha256 = createHash("sha256")
  .update(await readFile(N03_ZIP))
  .digest("hex");
await writeFile(
  "data/prefecture-lines.json",
  JSON.stringify({
    source: "国土交通省 国土数値情報 N03 行政区域データ（2026年1月1日時点）を簡略化・加工",
    input: "N03-20260101_GML.zip",
    inputSha256,
    lines,
  }) + "\n",
);
const points = lines.reduce((n, line) => n + line.coordinates.length, 0);
console.log(
  `municipalities=${municipalities.length} lines=${lines.length} points=${points} ambiguous=${ambiguous.length}`,
);
for (const edge of ambiguous.slice(0, 20))
  console.log(`ambiguous ${edge.codes.join(",")} ${JSON.stringify(edge.coordinates)}`);
