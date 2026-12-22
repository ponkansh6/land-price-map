import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { gzipSync } from "node:zlib";

import {
  buildPointsGeoJson,
  extractResidentialPoints,
  joinAreas,
  summarizeByCode,
  validateGeneratedData,
} from "../src/lib/land-price/data.ts";
import { PRICE_BANDS } from "../src/lib/land-price/bands.ts";
import { publishPair } from "../src/lib/land-price/publish.ts";
import { extractJrStations } from "../src/lib/land-price/jr-stations.ts";
import { buildZoneFeatures } from "../src/lib/land-price/jr-zones.ts";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, ".data");
const EXTRACTED_DIR = path.join(DATA_DIR, "extracted");
const OUT_DIR = path.join(ROOT, "public", "data", "2026");

const L01_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-26/L01-26_GML.zip";
const N03_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_GML.zip";
const N02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip";
const L01_ZIP = path.join(DATA_DIR, "L01-26_GML.zip");
const N03_ZIP = path.join(DATA_DIR, "N03-20260101_GML.zip");
const N02_ZIP = path.join(DATA_DIR, "N02-25_GML.zip");
const L01_EXPECTED_SHA256 = "fad8bbe76d25b682ccf761a492ddc2de001e0345569e044481d62ea84233faf8";

const N03_FILES = [
  "N03-20260101.shp",
  "N03-20260101.shx",
  "N03-20260101.dbf",
  "N03-20260101.prj",
  "N03-20260101.cpg",
];

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function downloadIfMissing(url: string, dest: string): Promise<void> {
  if (await exists(dest)) {
    console.log(`[skip] exists: ${path.relative(ROOT, dest)}`);
    return;
  }
  console.log(`[download] ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`download failed: ${url} (${res.status})`);
  }
  const tmp = `${dest}.tmp`;
  await mkdir(path.dirname(dest), { recursive: true });
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(tmp, buf);
  await rename(tmp, dest);
  console.log(
    `[saved] ${path.relative(ROOT, dest)} (${buf.byteLength.toLocaleString("en-US")} bytes)`,
  );
}

async function unzipFlat(zipPath: string, files: string[], outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  execFileSync("unzip", ["-o", "-j", zipPath, ...files, "-d", outDir], {
    stdio: "inherit",
  });
}

function jsonSize(json: string): { bytes: number; gzipBytes: number } {
  const bytes = Buffer.byteLength(json, "utf8");
  const gzipBytes = gzipSync(json).byteLength;
  return { bytes, gzipBytes };
}

function formatBytes(n: number): string {
  return `${n.toLocaleString("en-US")} B`;
}

function logSize(label: string, size: { bytes: number; gzipBytes: number }): void {
  console.log(`  ${label}: ${formatBytes(size.bytes)} (gzip ${formatBytes(size.gzipBytes)})`);
}

async function main(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(EXTRACTED_DIR, { recursive: true });

  await downloadIfMissing(L01_URL, L01_ZIP);
  await downloadIfMissing(N03_URL, N03_ZIP);
  await downloadIfMissing(N02_URL, N02_ZIP);

  const l01Hash = await sha256File(L01_ZIP);
  const n03Hash = await sha256File(N03_ZIP);
  const n02Hash = await sha256File(N02_ZIP);
  console.log(`[sha256] L01-26_GML.zip: ${l01Hash}`);
  console.log(`[sha256] N03-20260101_GML.zip: ${n03Hash}`);
  console.log(`[sha256] N02-25_GML.zip: ${n02Hash}`);
  if (l01Hash !== L01_EXPECTED_SHA256) {
    throw new Error(`L01 SHA-256 mismatch. expected=${L01_EXPECTED_SHA256} actual=${l01Hash}`);
  } else {
    console.log("[ok] L01 SHA-256 matches expected value");
  }

  console.log("[extract] L01 GeoJSON");
  await unzipFlat(L01_ZIP, ["L01-26_GML/L01-26.geojson"], EXTRACTED_DIR);

  console.log("[extract] N03 shapefile");
  await unzipFlat(N03_ZIP, N03_FILES, EXTRACTED_DIR);
  console.log("[extract] N02 JR station GeoJSON");
  await unzipFlat(N02_ZIP, ["N02-25_GML/UTF-8/N02-25_Station.geojson"], EXTRACTED_DIR);

  const simplifiedPath = path.join(DATA_DIR, "n03-simplified.geojson");
  const mapshaperBin = path.join(ROOT, "node_modules", ".bin", "mapshaper");
  const mapshaperArgs = [
    path.join(EXTRACTED_DIR, "N03-20260101.shp"),
    "-simplify",
    "0.5%",
    "keep-shapes",
    "-filter-fields",
    "N03_001,N03_003,N03_004,N03_005,N03_007",
    "-dissolve",
    "N03_007",
    "copy-fields=N03_001,N03_003,N03_004,N03_005",
    "-clean",
    "only-arcs",
    "snap-interval=0.0001",
    "-o",
    "format=geojson",
    "precision=0.0001",
    simplifiedPath,
  ];
  console.log(
    `[mapshaper] ${mapshaperBin} ${mapshaperArgs.map((a) => (a.includes(" ") ? `"${a}"` : a)).join(" ")}`,
  );
  execFileSync(mapshaperBin, mapshaperArgs, { stdio: "inherit" });

  console.log("[read] L01 points");
  const l01Raw = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "L01-26.geojson"), "utf8"),
  ) as unknown;
  const allFeatures = (l01Raw as { features?: unknown[] }).features?.length ?? 0;
  const points = extractResidentialPoints(l01Raw);
  const summaries = summarizeByCode(points);

  console.log("[read] N03 boundaries");
  const n03Raw = JSON.parse(await readFile(simplifiedPath, "utf8")) as unknown;
  const { areas, unmatchedCodes } = joinAreas(n03Raw, summaries);
  validateGeneratedData([...summaries.keys()], unmatchedCodes);
  const stationInput = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "N02-25_Station.geojson"), "utf8"),
  ) as unknown;
  const stations = extractJrStations(stationInput);
  const zones = buildZoneFeatures(
    areas.features.filter((area) => area.properties.code),
    points,
    stations,
  );
  const expectedCounts = new Map<string, number>();
  for (const point of points)
    expectedCounts.set(point.code, (expectedCounts.get(point.code) ?? 0) + 1);
  const actualCounts = new Map<string, number>();
  const areaKeys = new Set<string>();
  for (const area of zones.areas) {
    const p = area.properties;
    const key = `${p.code}:${p.zone}:${p.stationId ?? ""}`;
    if (areaKeys.has(key)) throw new Error(`区域キーが重複しています: ${key}`);
    areaKeys.add(key);
    actualCounts.set(p.code, (actualCounts.get(p.code) ?? 0) + p.count);
  }
  for (const [code, count] of expectedCounts) {
    if (actualCounts.get(code) !== count) {
      throw new Error(
        `圏内外の地点数が一致しません: ${code} expected=${count} actual=${actualCounts.get(code) ?? 0}`,
      );
    }
  }
  for (const point of points) {
    const station = zones.assignments.get(point.id);
    const key = `${point.code}:${station ? "inside" : "outside"}:${station?.stationId ?? ""}`;
    if (!areaKeys.has(key)) throw new Error(`地点の所属面がありません: ${point.id} (${key})`);
  }
  const pointsGeoJson = buildPointsGeoJson(points);
  pointsGeoJson.features.forEach((feature, index) => {
    const station = zones.assignments.get(points[index].id);
    feature.properties.zone = station ? "inside" : "outside";
    feature.properties.stationId = station?.stationId ?? null;
    feature.properties.stationName = station?.stationName ?? null;
  });

  // stats
  const prices = points.map((p) => p.price).sort((a, b) => a - b);
  const nationalMedian =
    prices.length === 0
      ? null
      : prices.length % 2 === 1
        ? prices[Math.floor(prices.length / 2)]
        : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2;

  const bandCounts = new Map<string, number>();
  for (const b of PRICE_BANDS) bandCounts.set(b.label, 0);
  for (const p of points) {
    const band = [...PRICE_BANDS].reverse().find((b) => p.price >= b.min);
    if (band) bandCounts.set(band.label, (bandCounts.get(band.label) ?? 0) + 1);
  }

  const missingAreas = areas.features.filter((f) => f.properties.count === 0).length;
  const sapporo = areas.features.find((f) => f.properties.code === "01101");

  console.log("");
  console.log("=== Validation ===");
  console.log(`  all point features: ${allFeatures.toLocaleString("en-US")}`);
  console.log(`  residential points: ${points.length.toLocaleString("en-US")}`);
  console.log(`  municipality codes (with points): ${summaries.size.toLocaleString("en-US")}`);
  console.log(
    `  national median: ${nationalMedian === null ? "null" : nationalMedian.toLocaleString("en-US")} 円/㎡`,
  );
  console.log("  price bands:");
  for (const b of PRICE_BANDS) {
    console.log(`    ${b.label}: ${(bandCounts.get(b.label) ?? 0).toLocaleString("en-US")}`);
  }
  console.log(`  unmatched codes (in points but not in boundary): ${unmatchedCodes.length}`);
  if (unmatchedCodes.length > 0) {
    console.log(
      `    ${unmatchedCodes.slice(0, 30).join(", ")}${unmatchedCodes.length > 30 ? " ..." : ""}`,
    );
  }
  console.log(
    `  areas with no data: ${missingAreas.toLocaleString("en-US")} / ${areas.features.length.toLocaleString("en-US")}`,
  );
  console.log(
    `  01101 Sapporo Chuo: median=${sapporo?.properties.median ?? "null"} count=${sapporo?.properties.count ?? "missing"}`,
  );

  console.log("");
  console.log("[write] public/data/2026");
  const areasJson = JSON.stringify({
    type: "FeatureCollection",
    features: zones.areas,
    municipalOutlines: { type: "FeatureCollection", features: zones.outlines },
  });
  const pointsJson = JSON.stringify(pointsGeoJson);
  const areasSize = jsonSize(areasJson);
  const pointsSize = jsonSize(pointsJson);
  await publishPair(OUT_DIR, areasJson, pointsJson);
  console.log("=== Output sizes ===");
  logSize("areas.geojson", areasSize);
  logSize("points.geojson", pointsSize);
  console.log(`  JR station groups: ${stations.length.toLocaleString("en-US")}`);
  console.log(
    `  inside/outside points: ${points.filter((p) => zones.assignments.get(p.id)).length.toLocaleString("en-US")} / ${points.filter((p) => !zones.assignments.get(p.id)).length.toLocaleString("en-US")}`,
  );
  console.log("done.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
