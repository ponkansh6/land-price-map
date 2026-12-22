import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { gzipSync } from "node:zlib";

import {
  SCHEMA_VERSION,
  buildPointsGeoJson,
  dedupePoints,
  extractPrefecturalPoints,
  extractResidentialPoints,
  median,
} from "../src/lib/land-price/data.ts";
import { publishPair } from "../src/lib/land-price/publish.ts";
import { extractJrStations } from "../src/lib/land-price/jr-stations.ts";
import { rankJrStations } from "../src/lib/land-price/jr-ranking.ts";
import { buildStationZones } from "../src/lib/land-price/jr-zones.ts";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, ".data");
const EXTRACTED_DIR = path.join(DATA_DIR, "extracted");
const OUT_DIR = path.join(ROOT, "public", "data", "2026");

const S12_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/S12/S12-25/S12-25_GML.zip";
const N02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip";
const L01_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-26/L01-26_GML.zip";
const L02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L02/L02-26/L02-26_GML.zip";

const S12_ZIP = path.join(DATA_DIR, "S12-25_GML.zip");
const N02_ZIP = path.join(DATA_DIR, "N02-25_GML.zip");
const L01_ZIP = path.join(DATA_DIR, "L01-26_GML.zip");
const L02_ZIP = path.join(DATA_DIR, "L02-26_GML.zip");

const EXPECTED_SHA256: Record<string, string> = {
  [S12_ZIP]: "0785e932a32b3ec15e1a1345537ae145eafe1c07bf38d5c16c11ee2b391e7a28",
  [N02_ZIP]: "aaf76af133b2e771e538fabc4646d2e443dc1d5a67b221382a28d744e706cc9f",
  [L01_ZIP]: "fad8bbe76d25b682ccf761a492ddc2de001e0345569e044481d62ea84233faf8",
  [L02_ZIP]: "224c3251e287a5b806702659bc3ae649d2e670ac305306d7367302c140390e6b",
};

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
  if (!res.ok || !res.body) throw new Error(`download failed: ${url} (${res.status})`);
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
  execFileSync("unzip", ["-o", "-j", zipPath, ...files, "-d", outDir], { stdio: "inherit" });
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
async function verifySha(filePath: string): Promise<void> {
  const actual = await sha256File(filePath);
  const expected = EXPECTED_SHA256[filePath];
  console.log(`[sha256] ${path.basename(filePath)}: ${actual}`);
  if (!expected) throw new Error(`SHA-256 expected value missing for ${filePath}`);
  if (actual !== expected) {
    throw new Error(
      `SHA-256 mismatch for ${path.basename(filePath)}. expected=${expected} actual=${actual}`,
    );
  }
  console.log(`[ok] ${path.basename(filePath)} SHA-256 matches expected value`);
}

async function main(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(EXTRACTED_DIR, { recursive: true });

  await downloadIfMissing(S12_URL, S12_ZIP);
  await downloadIfMissing(N02_URL, N02_ZIP);
  await downloadIfMissing(L01_URL, L01_ZIP);
  await downloadIfMissing(L02_URL, L02_ZIP);

  await verifySha(S12_ZIP);
  await verifySha(N02_ZIP);
  await verifySha(L01_ZIP);
  await verifySha(L02_ZIP);

  console.log("[extract] S12/N02/L01/L02 GeoJSON");
  await unzipFlat(S12_ZIP, ["S12-25_GML/UTF-8/S12-25_NumberOfPassengers.geojson"], EXTRACTED_DIR);
  await unzipFlat(N02_ZIP, ["N02-25_GML/UTF-8/N02-25_Station.geojson"], EXTRACTED_DIR);
  await unzipFlat(L01_ZIP, ["L01-26_GML/L01-26.geojson"], EXTRACTED_DIR);
  await unzipFlat(L02_ZIP, ["L02-26.geojson"], EXTRACTED_DIR);

  const s12Raw = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "S12-25_NumberOfPassengers.geojson"), "utf8"),
  ) as unknown;
  const n02Raw = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "N02-25_Station.geojson"), "utf8"),
  ) as unknown;
  const l01Raw = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "L01-26.geojson"), "utf8"),
  ) as unknown;
  const l02Raw = JSON.parse(
    await readFile(path.join(EXTRACTED_DIR, "L02-26.geojson"), "utf8"),
  ) as unknown;

  const stations = extractJrStations(n02Raw);
  const ranked = rankJrStations(s12Raw, stations, 500);
  console.log(
    `[rank] JR groups=${ranked.stats.jrGroups} excludedRows=${ranked.stats.excludedRows} top500=${ranked.stations.length}`,
  );

  const l01Points = extractResidentialPoints(l01Raw);
  const l02Points = extractPrefecturalPoints(l02Raw);
  console.log(`[points] L01 residential=${l01Points.length} L02 residential=${l02Points.length}`);
  const deduped = dedupePoints(l01Points, l02Points);
  console.log(
    `[dedupe] kept=${deduped.points.length} removedCommon=${deduped.removedCommon} removedSameAddress=${deduped.removedSameAddress.length}`,
  );
  for (const r of deduped.removedSameAddress.slice(0, 20)) {
    console.log(
      `  same-address removed L02=${r.l02Id} L01=${r.l01Id} distance=${r.distanceMeters.toFixed(2)}m`,
    );
  }

  const zones = buildStationZones(ranked.stations, deduped.points);
  console.log(
    `[zones] stations=${zones.areas.length} insidePoints=${zones.points.length} outsidePoints=${zones.outsideCount}`,
  );

  // validation
  const pointIds = new Set<string>();
  for (const p of zones.points) {
    if (pointIds.has(p.id)) throw new Error(`配信地点IDが重複しています: ${p.id}`);
    pointIds.add(p.id);
  }
  if (zones.points.length + zones.outsideCount !== deduped.points.length) {
    throw new Error(
      `地点数が一致しません: inside+outside=${zones.points.length + zones.outsideCount} deduped=${deduped.points.length}`,
    );
  }
  const stationIds = new Set<string>();
  for (const area of zones.areas) {
    if (stationIds.has(area.properties.stationId))
      throw new Error(`駅面IDが重複しています: ${area.properties.stationId}`);
    stationIds.add(area.properties.stationId);
    if (!Number.isInteger(area.properties.count) || area.properties.count < 0)
      throw new Error(`count不正: ${area.properties.stationId}`);
    if (area.properties.l01Count + area.properties.l02Count !== area.properties.count)
      throw new Error(`内訳不一致: ${area.properties.stationId}`);
    const pts = zones.points.filter((p) => p.stationId === area.properties.stationId);
    if (pts.length !== area.properties.count)
      throw new Error(`駅の地点数が一致しません: ${area.properties.stationId}`);
    const m = median(pts.map((p) => p.price));
    if (m !== area.properties.median)
      throw new Error(
        `中央値が一致しません: ${area.properties.stationId} expected=${m} actual=${area.properties.median}`,
      );
  }
  for (const p of zones.points) {
    if (!stationIds.has(p.stationId))
      throw new Error(`地点の所属駅がありません: ${p.id} -> ${p.stationId}`);
    const a = zones.assignments.get(p.id);
    if (!a || a.stationId !== p.stationId) throw new Error(`割当情報が一致しません: ${p.id}`);
  }

  const countDist = new Map<number, number>();
  for (const area of zones.areas)
    countDist.set(area.properties.count, (countDist.get(area.properties.count) ?? 0) + 1);
  const zeroStations = zones.areas
    .filter((a) => a.properties.count === 0)
    .map((a) => `${a.properties.rank}:${a.properties.stationName}`);
  console.log(`[validation] uniquePointIds=${pointIds.size} uniqueStations=${stationIds.size}`);
  console.log(
    `[distribution] zero=${zeroStations.length} one=${[...countDist.entries()].filter(([k]) => k === 1).reduce((s, [, v]) => s + v, 0)} two=${[...countDist.entries()].filter(([k]) => k === 2).reduce((s, [, v]) => s + v, 0)}`,
  );
  console.log(
    `  zero stations: ${zeroStations.slice(0, 20).join(", ")}${zeroStations.length > 20 ? " ..." : ""}`,
  );

  const areasJson = JSON.stringify({
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: zones.areas,
  });
  const pointsJson = JSON.stringify(buildPointsGeoJson(zones.points, zones.assignments));

  console.log("");
  console.log("=== Output sizes ===");
  logSize("areas.geojson", jsonSize(areasJson));
  logSize("points.geojson", jsonSize(pointsJson));

  console.log("[write] public/data/2026");
  await publishPair(OUT_DIR, areasJson, pointsJson);
  console.log("done.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
