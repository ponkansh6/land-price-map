import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  dedupePoints,
  extractPrefecturalPoints,
  extractResidentialPoints,
} from "../src/lib/land-price/data.ts";
import { extractJrStations, extractNonJrStations } from "../src/lib/land-price/jr-stations.ts";
import { nonJrPassengerTotals, rankJrStations } from "../src/lib/land-price/jr-ranking.ts";
import { selectStations } from "../src/lib/land-price/station-selection.ts";
import { drawnStationIds } from "../src/lib/land-price/railways.ts";
import { buildZones } from "../src/lib/land-price/jr-zones.ts";
import { parseMunicipalities } from "../src/lib/land-price/municipalities.ts";
import { JR_STATION_LIMIT } from "../src/lib/land-price/schema.ts";
import { loadTradeInputs, runSupplement } from "./trade-data.ts";

/** Plan 05 §6.2: trial calculation and audit report; publishes nothing. */
const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, ".data");
const EXTRACTED_DIR = path.join(DATA_DIR, "extracted");

async function main(): Promise<void> {
  const readJson = async (name: string) =>
    JSON.parse(await readFile(path.join(EXTRACTED_DIR, name), "utf8")) as unknown;
  const n02Raw = await readJson("N02-25_Station.geojson");
  const s12Raw = await readJson("S12-25_NumberOfPassengers.geojson");
  const stations = extractJrStations(n02Raw);
  const ranked = rankJrStations(s12Raw, stations, JR_STATION_LIMIT);
  const deduped = dedupePoints(
    extractResidentialPoints(await readJson("L01-26.geojson")),
    extractPrefecturalPoints(await readJson("L02-26.geojson")),
  );
  const municipalities = parseMunicipalities(
    JSON.parse(await readFile(path.join(DATA_DIR, "n03-simplified.geojson"), "utf8")) as unknown,
  );
  const selection = selectStations({
    jrRanked: ranked.stations,
    jrStationIds: new Set(stations.map((s) => s.stationId)),
    nonJrTotals: nonJrPassengerTotals(s12Raw).totals,
    nonJrStations: extractNonJrStations(n02Raw),
    municipalities,
    drawnStationIds: drawnStationIds(
      (n02Raw as { features: Parameters<typeof drawnStationIds>[0] }).features,
    ),
  });
  console.log(
    `[select] stations=${selection.stations.length} adoptedNonJr=${selection.audit.adoptedNonJr} wideTarget=${selection.wideIds.size}`,
  );
  const zones = buildZones(selection.stations, municipalities, deduped.points, selection.wideIds);
  const inputs = await loadTradeInputs(ROOT);
  const outcome = await runSupplement({
    root: ROOT,
    stations: selection.stations,
    municipalities,
    points: zones.points,
    inputs,
  });
  console.log(`[trades] rows=${inputs.totalRows} eligible=${inputs.trades.length}`);
  console.log(`[excluded] ${JSON.stringify(inputs.excluded)}`);
  console.log(
    `[assign] assigned=${outcome.assignedCount} outsideZone=${outcome.outsideZone} ` +
      `unassigned=${Object.values(outcome.unassignedByPrefecture).reduce((a, b) => a + b, 0)}`,
  );
  for (const [label, ev] of [
    ["12期", outcome.evaluation12],
    ["20期", outcome.evaluation20],
  ] as const) {
    console.log(
      `[eval ${label}] stations=${ev.a.stations} A median=${ev.a.medianError} p90=${ev.a.p90Error} ` +
        `B median=${ev.b.medianError} p90=${ev.b.p90Error} C median=${ev.c.medianError} p90=${ev.c.p90Error} ` +
        `missingFactors=${ev.c.missingFactors} chosen=${ev.chosen}`,
    );
  }
  const rows: string[] = [
    "stationId,stationName,rank,publicCount,publicMedian,candidate12,candidate20,needed,adopted,window,towns,maxTownRatio,adjustment,displayMedian,reason",
  ];
  let targets = 0,
    done12 = 0,
    done20 = 0,
    unmet = 0;
  for (const area of zones.areas) {
    if (area.properties.kind !== "station" || area.properties.count > 2) continue;
    targets++;
    const r = outcome.byStation.get(area.properties.stationId)!;
    const towns = new Map<string, number>();
    for (const t of r.adopted) towns.set(t.townKey, (towns.get(t.townKey) ?? 0) + 1);
    const maxTown = r.adopted.length ? Math.max(...towns.values()) / r.adopted.length : 0;
    let reason = "";
    if (r.tradeWindowQuarters === 12) done12++;
    else if (r.tradeWindowQuarters === 20) done20++;
    else {
      unmet++;
      reason = `候補${r.candidate20}件で合計${area.properties.count + r.candidate20}件未達`;
    }
    rows.push(
      [
        area.properties.stationId,
        area.properties.stationName,
        area.properties.rank,
        area.properties.count,
        area.properties.median ?? "",
        r.candidate12,
        r.candidate20,
        Math.max(0, 3 - area.properties.count),
        r.tradeCount,
        r.tradeWindowQuarters,
        towns.size,
        maxTown.toFixed(3),
        r.tradeAdjustment,
        r.displayMedian ?? "",
        reason,
      ].join(","),
    );
  }
  console.log(`[targets] total=${targets} 3年達成=${done12} 5年追加=${done20} 未達=${unmet}`);
  const reportDir = path.join(DATA_DIR, "reports");
  await mkdir(reportDir, { recursive: true });
  await writeFile(path.join(reportDir, "trades-report.csv"), rows.join("\n") + "\n");
  console.log(`[report] ${path.join(reportDir, "trades-report.csv")}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
