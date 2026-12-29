import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import mapshaper from "mapshaper";
import { detailKey, geometryBounds, hasBounds } from "../src/lib/land-price/area-details.ts";
import { pointInGeometry, validGeometry } from "../src/lib/land-price/geometry.ts";
import { overviewShapes, trimMergedFill } from "../src/lib/land-price/display-geometry.ts";
import { mergeZones } from "../src/lib/land-price/merge-zones.ts";
import { isAreasCollection } from "../src/lib/land-price/collections.ts";
import {
  clipPrefectureLines,
  readPrefectureLines,
} from "../src/lib/land-price/prefecture-lines.ts";

const compress = promisify(brotliCompress);
const dev = process.argv.includes("--dev");
const dir = "public/data/2026";
async function publish(name, data) {
  const path = `${dir}/${name}.geojson`;
  if (dev) return writeFile(path, data);
  const encoded = await compress(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: name.startsWith("area-detail-") ? 9 : 10,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    },
  });
  await writeFile(`${path}.br`, encoded);
}

const input = await readFile(`${dir}/areas.geojson`);
const areas = JSON.parse(input);
const { zones, hash } = JSON.parse(await readFile("data/coastal-zones.json", "utf8"));
if (hash !== createHash("sha256").update(input).digest("hex") || !Object.keys(zones).length)
  throw Error("pnpm data:prepare-coastal-zones を実行してください");
let prefectureLines;
try {
  prefectureLines = readPrefectureLines(
    JSON.parse(await readFile("data/prefecture-lines.json", "utf8")),
  );
} catch {
  throw new Error(
    "県境線データがありません。pnpm data:prepare-prefecture-lines を実行してください",
  );
}
const points = await readFile(`${dir}/points.geojson`);
const features = JSON.parse(points).features;
const pointsByArea = Object.groupBy(features, (point) => point.properties.areaId);
if (!isAreasCollection(areas)) throw new Error("区域データの形式が不正です");

const { merged, remaining } = mergeZones(areas.features, features, zones);

// Simplify shared edges together. Keep original properties and order
// so that search, point validation and fitBounds do not depend on map detail.
async function simplify(interval, precision) {
  const output = await mapshaper.applyCommands(
    `-i areas.geojson -simplify dp interval=${interval}m keep-shapes -o format=geojson precision=${precision} simplified.geojson`,
    { "areas.geojson": input },
  );
  const shapes = JSON.parse(output["simplified.geojson"]).features;
  return areas.features.map(({ properties }, index) => {
    const shape = shapes[index];
    if (shape.properties.areaId !== properties.areaId) throw new Error("区域の順序が一致しません");
    if (
      !validGeometry(shape.geometry) ||
      (properties.kind === "station" && shape.geometry.type !== "Polygon")
    )
      return null;
    return shape.geometry;
  });
}

// Compare area ratios in the same coordinate space. A narrow remnant can
// grow considerably when a hole disappears, even with an unchanged bbox.
function planarArea(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  for (const polygon of polygons) {
    for (const [index, ring] of polygon.entries()) {
      let twiceArea = 0;
      for (let i = 1; i < ring.length; i++) {
        const [x, y] = ring[i - 1];
        const [nextX, nextY] = ring[i];
        twiceArea += (x - nextX) * (y + nextY);
      }
      total += ((index === 0 ? 1 : -1) * Math.abs(twiceArea)) / 2;
    }
  }
  return total;
}

// Only the generated fill is adjusted. Never move the coastline, fit
// bounds, station outlines, source data or the ownership of a sample.
for (const [id, { coastalDisplay }] of merged) {
  const fill = coastalDisplay.fill;
  if (zones[id] || fill?.type !== "MultiPolygon") continue;
  const trimmed = trimMergedFill(fill);
  const bounds = geometryBounds(fill);
  const area = planarArea(fill);
  if (
    geometryBounds(trimmed).every((v, i) => v === bounds[i]) &&
    Math.abs(planarArea(trimmed) - area) <= area * 0.0001 &&
    (pointsByArea[id] ?? []).every(
      ({ geometry: { coordinates: p } }) =>
        pointInGeometry(p, fill) === pointInGeometry(p, trimmed),
    )
  )
    coastalDisplay.fill = trimmed;
}

const candidates = await simplify(200, 0.0001);
const simplified = overviewShapes(
  areas.features.map(({ properties: { areaId }, geometry }, i) => {
    const display = merged.get(areaId)?.coastalDisplay ?? zones[areaId];
    const fixed = display || remaining.has(areaId);
    const area = planarArea(geometry);
    return {
      source: display?.fill ?? remaining.get(areaId) ?? geometry,
      coarse: fixed ? null : candidates[i],
      accept: (shape) => Math.abs(planarArea(shape) - area) <= area * 0.25,
      points: (pointsByArea[areaId] ?? []).map((p) => p.geometry.coordinates),
    };
  }),
);
const details = await simplify(10, 0.00001);
const byId = new Map();
const overview = areas.features
  .map(({ properties, geometry }, index) => {
    // Use the exact remaining fragments. Simplified outlines still include absorbed land.
    if (remaining.has(properties.areaId)) {
      const rest = remaining.get(properties.areaId);
      return rest
        ? {
            type: "Feature",
            properties,
            geometry: rest,
            bbox: geometryBounds(rest),
            fullResolution: true,
          }
        : null;
    }
    const { areaId } = properties;
    const originalBounds = geometryBounds(geometry);
    const display = merged.get(areaId);
    if (display || zones[areaId])
      return {
        type: "Feature",
        properties,
        bbox: display?.coastalDisplay.fill
          ? geometryBounds(display.coastalDisplay.fill)
          : originalBounds,
        geometry,
        fullResolution: true,
        coastalDisplay: display?.coastalDisplay ?? zones[areaId],
        mergedInto: display?.mergedInto,
      };
    const originalArea = planarArea(geometry);
    const detail = details[index];
    // Keep the source when rounding removes a distant island or a thin polygon.
    if (
      detail &&
      Math.abs(planarArea(detail) - originalArea) <= originalArea * 0.02 &&
      geometryBounds(detail).every((v, i) => Math.abs(v - originalBounds[i]) <= 0.00015) &&
      (pointsByArea[areaId] ?? []).every(
        ({ geometry: { coordinates } }) =>
          pointInGeometry(coordinates, geometry) === pointInGeometry(coordinates, detail),
      )
    )
      geometry = detail;
    const bbox = geometryBounds(geometry);
    const coarse = simplified[index];
    if (JSON.stringify(coarse) === JSON.stringify(geometry)) {
      return { type: "Feature", properties, bbox, geometry, fullResolution: true };
    }
    byId.set(areaId, { type: "Feature", id: areaId, properties: null, geometry });
    return { type: "Feature", properties, bbox, geometry: coarse };
  })
  .filter(Boolean);
import { markBorders } from "../src/lib/land-price/borders.ts";
markBorders(overview);
const fine = overview.map((f) => ({
  ...f,
  geometry: byId.get(f.properties.areaId)?.geometry ?? f.geometry,
}));
markBorders(fine);
// Plan 18: clip the pre-cut prefecture borders to the displayed
// station/wide faces at each resolution. Areas with a line at either
// resolution carry the field at both (possibly empty), so the browser
// can register the line once and update it by id.
const zoneFaces = (list) =>
  list.map((a) => ({
    areaId: a.properties.areaId,
    kind: a.properties.kind,
    geometry: a.coastalDisplay ? a.coastalDisplay.fill : a.geometry,
  }));
const overviewZoneLines = clipPrefectureLines(prefectureLines, zoneFaces(overview));
const fineZoneLines = clipPrefectureLines(prefectureLines, zoneFaces(fine));
for (const [i, f] of fine.entries()) {
  const id = f.properties.areaId;
  const overviewLines = overviewZoneLines.get(id);
  const fineLines = fineZoneLines.get(id);
  if (!overviewLines && !fineLines) continue;
  overview[i].zonePrefectureLines = overviewLines ?? [];
  f.zonePrefectureLines = fineLines ?? [];
}
const zoneLineStats = (map) =>
  `${map.size} areas, ${[...map.values()].reduce((n, l) => n + l.length, 0)} lines`;
console.log(
  `zone prefecture lines: overview ${zoneLineStats(overviewZoneLines)}, detail ${zoneLineStats(fineZoneLines)}`,
);
// Even an unchanged polygon can gain or lose shared edges when its
// neighbour changes resolution. Encode these line-only changes in order.
const chunks = new Map();
let lineOnlyChunks = 0;
for (const [i, f] of fine.entries()) {
  const id = f.properties.areaId;
  const initial = overview[i];
  let detail = byId.get(id);
  if (!detail) {
    const borderDiffers =
      JSON.stringify(initial.municipal) !== JSON.stringify(f.municipal) ||
      JSON.stringify(initial.prefectural) !== JSON.stringify(f.prefectural);
    const zoneDiffers =
      JSON.stringify(initial.zonePrefectureLines) !== JSON.stringify(f.zonePrefectureLines);
    if (!borderDiffers && !zoneDiffers) continue;
    if (zoneDiffers && !borderDiffers) {
      // Keep fullResolution (coastal/merged faces require it); fetch the
      // detail chunk for the line only.
      initial.zonePrefectureDetail = true;
      lineOnlyChunks++;
    } else delete initial.fullResolution;
    detail = {
      type: "Feature",
      id,
      properties: null,
      // Coastal faces keep their clipped fill; its bounds are the bbox.
      geometry: initial.coastalDisplay?.fill ?? f.geometry,
    };
  }
  const key = detailKey(initial.bbox);
  if (!chunks.has(key)) chunks.set(key, []);
  chunks.get(key).push(detail);
  if (f.municipal) detail.municipal = f.municipal;
  if (f.prefectural) detail.prefectural = f.prefectural;
  if (f.zonePrefectureLines !== undefined) detail.zonePrefectureLines = f.zonePrefectureLines;
}
console.log(`line-only detail areas: ${lineOnlyChunks}`);
const collection = (features) => ({
  type: "FeatureCollection",
  schemaVersion: areas.schemaVersion,
  features,
});
if (!overview.every(hasBounds) || !isAreasCollection(collection(overview)))
  throw new Error(
    `簡略化した区域データの形式が不正です: ${overview
      .filter((a) => !hasBounds(a))
      .slice(0, 10)
      .map((a) => a.properties.areaId)
      .join(",")}`,
  );
await Promise.all(
  [...chunks].map(([key, features]) =>
    publish(`area-detail-${key}`, JSON.stringify(collection(features))),
  ),
);
await publish("area-overview", JSON.stringify(collection(overview)));
if (!dev) await publish("points", points);

import { simplifyRail } from "../src/lib/land-price/railways.ts";
import {
  railClasses,
  validRailLine,
  RAIL_VERSION,
  readRailways,
} from "../src/lib/land-price/railway-format.ts";
const rails = JSON.parse(await readFile(dir + "/railways.geojson", "utf8"));
const ids = areas.features
  .flatMap(({ properties: p }) => (p.kind === "station" ? [p.stationId] : []))
  .sort();
if (
  rails.version !== RAIL_VERSION ||
  rails.type !== "FeatureCollection" ||
  JSON.stringify(ids) !== JSON.stringify(rails.ids)
)
  throw new Error("鉄道データを pnpm data:prepare-railways で再生成してください");

const groups = new Map(railClasses.map((c) => [c, []]));
for (const { geometry, properties } of rails.features) {
  const lines = groups.get(properties.railClass);
  if (!lines || geometry.type !== "LineString" || !validRailLine(geometry.coordinates))
    throw Error("鉄道線不正");
  lines.push(simplifyRail(geometry.coordinates));
}
await publish(
  "railway-overview",
  JSON.stringify(
    readRailways({
      type: "FeatureCollection",
      version: RAIL_VERSION,
      features: railClasses.map((railClass) => ({
        type: "Feature",
        properties: { railClass },
        geometry: { type: "MultiLineString", coordinates: groups.get(railClass) },
      })),
    }),
  ),
);
