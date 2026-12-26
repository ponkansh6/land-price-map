import { deepStrictEqual } from "node:assert/strict";
import {
  DATA_DIR,
  EXTRACTED_DIR,
  downloadIfMissing,
  verifySha,
  unzipFlat,
  S12_URL,
  S12_ZIP,
  N02_URL,
  N02_ZIP,
  L01_URL,
  L01_ZIP,
  L02_URL,
  L02_ZIP,
  N03_URL,
  N03_ZIP,
} from "./source-files.ts";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

import {
  SCHEMA_VERSION,
  buildPointsGeoJson,
  dedupePoints,
  extractPrefecturalPoints,
  extractResidentialPoints,
  median,
} from "../src/lib/land-price/data.ts";
import { isAreasCollection, isPointsCollection } from "../src/lib/land-price/collections.ts";
import { publishPair } from "../src/lib/land-price/publish.ts";
import { extractJrStations, extractNonJrStations } from "../src/lib/land-price/jr-stations.ts";
import { nonJrPassengerTotals, rankJrStations } from "../src/lib/land-price/jr-ranking.ts";
import { buildZones } from "../src/lib/land-price/jr-zones.ts";
import { parseMunicipalities } from "../src/lib/land-price/municipalities.ts";
import { JR_STATION_LIMIT } from "../src/lib/land-price/schema.ts";
import { selectStations } from "../src/lib/land-price/station-selection.ts";
import { drawnStationIds } from "../src/lib/land-price/railways.ts";
import { reuseUnaffectedSupplements } from "../src/lib/land-price/supplement-reuse.ts";
import { applySupplement, loadTradeInputs, runSupplement } from "./trade-data.ts";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "data", "2026");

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

  await downloadIfMissing(S12_URL, S12_ZIP);
  await downloadIfMissing(N02_URL, N02_ZIP);
  await downloadIfMissing(L01_URL, L01_ZIP);
  await downloadIfMissing(L02_URL, L02_ZIP);
  await downloadIfMissing(N03_URL, N03_ZIP);

  await verifySha(S12_ZIP);
  await verifySha(N02_ZIP);
  await verifySha(L01_ZIP);
  await verifySha(L02_ZIP);
  await verifySha(N03_ZIP);

  console.log("[extract] S12/N02/L01/L02 GeoJSON + N03 shapefile");
  await unzipFlat(S12_ZIP, ["S12-25_GML/UTF-8/S12-25_NumberOfPassengers.geojson"], EXTRACTED_DIR);
  await unzipFlat(N02_ZIP, ["N02-25_GML/UTF-8/N02-25_Station.geojson"], EXTRACTED_DIR);
  await unzipFlat(L01_ZIP, ["L01-26_GML/L01-26.geojson"], EXTRACTED_DIR);
  await unzipFlat(L02_ZIP, ["L02-26.geojson"], EXTRACTED_DIR);
  await unzipFlat(
    N03_ZIP,
    [
      "N03-20260101.shp",
      "N03-20260101.shx",
      "N03-20260101.dbf",
      "N03-20260101.prj",
      "N03-20260101.cpg",
    ],
    EXTRACTED_DIR,
  );
  const simplifiedPath = path.join(DATA_DIR, "n03-simplified.geojson");
  execFileSync(
    path.join(ROOT, "node_modules", ".bin", "mapshaper"),
    [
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
    ],
    { stdio: "inherit" },
  );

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
  const ranked = rankJrStations(s12Raw, stations, JR_STATION_LIMIT);
  console.log(
    `[rank] JR groups=${ranked.stats.jrGroups} excludedRows=${ranked.stats.excludedRows} top${JR_STATION_LIMIT}=${ranked.stations.length}`,
  );

  // Plan 12: JR top 1,000; non-JR thresholds split by drawn routes.
  const municipalities = parseMunicipalities(
    JSON.parse(await readFile(simplifiedPath, "utf8")) as unknown,
  );
  console.log(`[municipalities] count=${municipalities.length}`);
  const nonJr = nonJrPassengerTotals(s12Raw);
  const selection = selectStations({
    jrRanked: ranked.stations,
    jrStationIds: new Set(stations.map((s) => s.stationId)),
    nonJrTotals: nonJr.totals,
    nonJrStations: extractNonJrStations(n02Raw),
    municipalities,
    drawnStationIds: drawnStationIds(
      (n02Raw as { features: Parameters<typeof drawnStationIds>[0] }).features,
    ),
  });
  const selectedStations = selection.stations;
  const wideIds = selection.wideIds;
  console.log(
    `[select] threshold800=${selection.audit.threshold} (${selection.audit.thresholdStationId}) ` +
      `threshold1000=${selection.audit.drawnThreshold} (${selection.audit.drawnThresholdStationId}) ` +
      `nonJrGroups=${selection.audit.nonJrGroups} belowOrEqual=${selection.audit.excludedBelowOrEqual} ` +
      `sameIdAsJr=${selection.audit.excludedSameIdAsJr} tokyo=${selection.audit.excludedTokyo} ` +
      `nearJr=${selection.audit.excludedNearJr} nearExceptions=${selection.audit.nearJrExceptions.length} ` +
      `adoptedNonJr=${selection.audit.adoptedNonJr} ` +
      `stations=${selectedStations.length} wideTarget=${wideIds.size}`,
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

  const zonesStart = Date.now();
  const zones = buildZones(selectedStations, municipalities, deduped.points, wideIds);
  console.log(
    `[zones] buildZonesMs=${Date.now() - zonesStart} distanceCalculations=${zones.distanceCalculations} ` +
      `omittedWide=${zones.omittedWide.join(",") || "none"} omittedOutside=${zones.omittedOutside.join(",") || "none"}`,
  );

  // Plan 05: supplement sparse station areas with land trades. Original
  // public stats and point assignments are not modified.
  const reuseUnaffected = process.argv.includes("--reuse-unaffected-supplements");
  if (reuseUnaffected && process.argv.includes("--reuse-station-supplements"))
    throw Error("補完引継ぎオプションは同時指定できません");
  if (reuseUnaffected) {
    const oldAreas: unknown = JSON.parse(
      await readFile(path.join(OUT_DIR, "areas.geojson"), "utf8"),
    );
    const oldPoints: unknown = JSON.parse(
      await readFile(path.join(OUT_DIR, "points.geojson"), "utf8"),
    );
    if (!isAreasCollection(oldAreas) || !isPointsCollection(oldPoints, oldAreas.features))
      throw Error("既存データが不正です");
    const result = reuseUnaffectedSupplements({
      oldAreas: oldAreas.features,
      oldPoints: oldPoints.features,
      newAreas: zones.areas,
      newPoints: zones.points,
    });
    console.log(
      `[trades] reusedUnaffected=${result.reusedStationIds.length} ` +
        `skipped=${result.skippedStationIds.length} (${result.skippedStationIds.join(",")}) ` +
        `added=${result.addedStationIds.length} deleted=${result.deletedStationIds.length}`,
    );
  } else if (process.argv.includes("--reuse-station-supplements")) {
    const oldAreas: unknown = JSON.parse(
      await readFile(path.join(OUT_DIR, "areas.geojson"), "utf8"),
    );
    const oldPoints: unknown = JSON.parse(
      await readFile(path.join(OUT_DIR, "points.geojson"), "utf8"),
    );
    if (!isAreasCollection(oldAreas) || !isPointsCollection(oldPoints, oldAreas.features))
      throw Error("既存データが不正です");
    const current = buildPointsGeoJson(zones.points, zones.assignments);
    const stationPoints = (features: typeof oldPoints.features) =>
      new Map(
        features.filter((f) => f.properties.kind === "station").map((f) => [f.properties.id, f]),
      );
    deepStrictEqual(
      stationPoints(current.features),
      stationPoints(oldPoints.features),
      "駅圏の公的地点が変わりました",
    );
    const old = new Map(
      oldAreas.features
        .filter((f) => f.properties.kind === "station")
        .map((f) => [f.properties.areaId, f.properties]),
    );
    for (const { properties: p } of zones.areas) {
      if (p.kind !== "station") continue;
      const prev = old.get(p.areaId);
      if (!prev) throw Error("新規駅: " + p.areaId);
      const {
        displayCount,
        displayMedian,
        tradeCount,
        tradeWindowQuarters,
        tradeEnd,
        tradeAdjustment,
      } = prev;
      Object.assign(p, {
        displayCount,
        displayMedian,
        tradeCount,
        tradeWindowQuarters,
        tradeEnd,
        tradeAdjustment,
      });
      deepStrictEqual(p, prev);
      old.delete(p.areaId);
    }
    if (old.size) throw Error("削除駅があります");
    console.log("[trades] reused", zones.areas.filter((f) => f.properties.tradeCount > 0).length);
  } else {
    const tradeInputs = await loadTradeInputs(ROOT);
    const supplement = await runSupplement({
      root: ROOT,
      stations: selectedStations,
      municipalities,
      points: zones.points,
      inputs: tradeInputs,
    });
    applySupplement(zones.areas, supplement);
    const supplemented = zones.areas.filter(
      (a) => a.properties.kind === "station" && a.properties.tradeCount > 0,
    );
    console.log(
      `[trades] rows=${tradeInputs.totalRows} eligible=${tradeInputs.trades.length} ` +
        `assigned=${supplement.assignedCount} outsideZone=${supplement.outsideZone} ` +
        `unassigned=${Object.values(supplement.unassignedByPrefecture).reduce((a, b) => a + b, 0)}`,
    );
    console.log(`[trades] excluded=${JSON.stringify(tradeInputs.excluded)}`);
    console.log(
      `[trades] adjustment12=${supplement.adjustment12} adjustment20=${supplement.adjustment20} ` +
        `supplementedStations=${supplemented.length} factorMissingAdopted=${supplement.factorMissingAdopted}`,
    );
    for (const area of supplemented) {
      const p = area.properties;
      if (p.displayCount !== p.count + p.tradeCount || p.displayCount < 3) {
        throw new Error(`補完後の件数が不正です: ${p.areaId}`);
      }
      const result = supplement.byStation.get(p.kind === "station" ? p.stationId : "")!;
      const recomputed = median([
        ...zones.points.filter((pt) => pt.areaId === p.areaId).map((pt) => pt.price),
        ...result.adopted.map((t) => t.price),
      ]);
      if (recomputed !== p.displayMedian) {
        throw new Error(`補完後の中央値が再計算と一致しません: ${p.areaId}`);
      }
    }
  }
  console.log(
    `[zones] areas=${zones.areas.length} stationPoints=${zones.stationCount} widePoints=${zones.wideCount} outsidePoints=${zones.outsideCount}`,
  );

  // validation: input ID set == delivered ID set, per-area stats recompute
  const inputIds = new Set(deduped.points.map((p) => p.id));
  const pointIds = new Set<string>();
  for (const p of zones.points) {
    if (pointIds.has(p.id)) throw new Error(`配信地点IDが重複しています: ${p.id}`);
    pointIds.add(p.id);
  }
  if (pointIds.size !== inputIds.size || [...inputIds].some((id) => !pointIds.has(id))) {
    throw new Error(
      `入力と配信の地点ID集合が一致しません: input=${inputIds.size} delivered=${pointIds.size}`,
    );
  }
  if (zones.stationCount + zones.wideCount + zones.outsideCount !== deduped.points.length) {
    throw new Error("駅圏+広域+圏外が全地点数と一致しません");
  }
  for (const area of zones.areas) {
    if (area.properties.kind === "wide" && !wideIds.has(area.properties.stationId))
      throw new Error(`広域対象外の駅に広域面があります: ${area.properties.areaId}`);
  }
  const byArea = new Map<string, typeof zones.points>();
  for (const p of zones.points) {
    const list = byArea.get(p.areaId) ?? [];
    list.push(p);
    byArea.set(p.areaId, list);
    const a = zones.assignments.get(p.id);
    if (!a || a.areaId !== p.areaId) throw new Error(`割当情報が一致しません: ${p.id}`);
  }
  const areaIds = new Set<string>();
  for (const area of zones.areas) {
    const props = area.properties;
    if (areaIds.has(props.areaId)) throw new Error(`面IDが重複しています: ${props.areaId}`);
    areaIds.add(props.areaId);
    if (props.l01Count + props.l02Count !== props.count)
      throw new Error(`内訳不一致: ${props.areaId}`);
    const pts = byArea.get(props.areaId) ?? [];
    if (pts.length !== props.count) throw new Error(`地点数が一致しません: ${props.areaId}`);
    const m = median(pts.map((p) => p.price));
    if (m !== props.median) throw new Error(`中央値が一致しません: ${props.areaId}`);
  }
  for (const p of zones.points) {
    if (!areaIds.has(p.areaId)) throw new Error(`地点の所属面がありません: ${p.id}`);
  }
  for (const kind of ["station", "wide", "outside"] as const) {
    const areas = zones.areas.filter((a) => a.properties.kind === kind);
    const zero = areas.filter((a) => a.properties.count === 0).length;
    console.log(`[distribution:${kind}] areas=${areas.length} zero=${zero}`);
  }
  console.log(`[validation] uniquePointIds=${pointIds.size} uniqueAreas=${areaIds.size}`);

  const areasCollection = {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: zones.areas,
  };
  const pointsCollection = buildPointsGeoJson(zones.points, zones.assignments);
  if (!isAreasCollection(areasCollection) || !isPointsCollection(pointsCollection, zones.areas)) {
    throw new Error("配信する区域と地点が画面の読み込み条件を満たしません");
  }
  const areasJson = JSON.stringify(areasCollection);
  const pointsJson = JSON.stringify(pointsCollection);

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
