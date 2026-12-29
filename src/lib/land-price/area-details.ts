import type { Feature, Polygon, MultiPolygon, LineString, MultiLineString } from "geojson";
import type { AreaFeature, StationAreaProperties, WideAreaProperties } from "./jr-zones.ts";
import { geometryBounds, type Bounds, isRecord, validGeometry, validPosition } from "./geometry.ts";
import { SCHEMA_VERSION } from "./schema.ts";

export { geometryBounds, type Bounds };
export type OverviewArea = AreaFeature & {
  bbox: Bounds;
  mergedInto?: string;
  priceSource?: StationAreaProperties | WideAreaProperties;
  coastalDisplay?: {
    fill: Polygon | MultiPolygon | null;
    outline: LineString | MultiLineString | null;
  };
  municipal?: number[];
  prefectural?: number[];
  zonePrefectureLines?: number[][][];
  // Face is final at overview resolution, but the zone prefecture line
  // still changes in the detail data and must be fetched (plan 18).
  zonePrefectureDetail?: true;
  fullResolution?: true;
};

function validRuns(runs: unknown): runs is number[] | undefined {
  return (
    runs === undefined ||
    (Array.isArray(runs) &&
      runs.length % 2 === 0 &&
      runs.every((n, i) => Number.isSafeInteger(n) && n >= 0 && (!i || n > runs[i - 1])))
  );
}

export function validZonePrefectureLines(lines: unknown): lines is number[][][] | undefined {
  return (
    lines === undefined ||
    (Array.isArray(lines) &&
      lines.every(
        (line) =>
          Array.isArray(line) &&
          line.length >= 2 &&
          line.every(validPosition) &&
          line.every((p, i) => i === 0 || p[0] !== line[i - 1][0] || p[1] !== line[i - 1][1]),
      ))
  );
}

export function hasBounds(area: AreaFeature): area is OverviewArea {
  const marked = area as OverviewArea;
  if (!validRuns(marked.municipal) || !validRuns(marked.prefectural)) return false;
  if (!validZonePrefectureLines(marked.zonePrefectureLines)) return false;
  if (marked.zonePrefectureLines !== undefined && area.properties.kind === "outside") return false;
  if (
    "zonePrefectureDetail" in area &&
    (area.zonePrefectureDetail !== true || marked.zonePrefectureLines === undefined)
  )
    return false;
  if ("fullResolution" in area && area.fullResolution !== true) return false;
  if ("coastalDisplay" in area) {
    const c = area.coastalDisplay;
    if (
      !("fullResolution" in area) ||
      area.properties.kind === "outside" ||
      !isRecord(c) ||
      (c.fill !== null && !validGeometry(c.fill))
    )
      return false;
    const line = c.outline;
    if (line !== null) {
      if (!isRecord(line)) return false;
      const lines =
        line.type === "LineString"
          ? [line.coordinates]
          : line.type === "MultiLineString"
            ? line.coordinates
            : null;
      if (
        !Array.isArray(lines) ||
        !lines.length ||
        !lines.every((l) => Array.isArray(l) && l.length >= 2 && l.every(validPosition))
      )
        return false;
    }
  }
  const b = area.bbox;
  return (
    Array.isArray(b) &&
    b.length === 4 &&
    validPosition(b.slice(0, 2)) &&
    validPosition(b.slice(2)) &&
    b[0] <= b[2] &&
    b[1] <= b[3]
  );
}

// Store each whole polygon once. Use its detailed extent for viewport tests,
// including islands and areas which straddle a grid line.
export function detailKey([west, south, east, north]: Bounds): string {
  return `${Math.floor((west + east) / 2)}-${Math.floor((south + north) / 2)}`;
}

export function neededDetails(areas: OverviewArea[], viewport: Bounds | null, selectedId?: string) {
  const keys = new Set<string>();
  const selected = areas.find((a) => a.properties.areaId === selectedId);
  if (selected) keys.add(detailKey(selected.bbox));
  if (viewport) {
    const [west, south, east, north] = viewport;
    for (const { bbox } of areas) {
      if (bbox[0] <= east && bbox[2] >= west && bbox[1] <= north && bbox[3] >= south)
        keys.add(detailKey(bbox));
    }
  }
  return [...keys];
}

export function readDetails(value: unknown, expected: OverviewArea[]) {
  if (
    !isRecord(value) ||
    value.type !== "FeatureCollection" ||
    value.schemaVersion !== SCHEMA_VERSION ||
    !Array.isArray(value.features) ||
    value.features.length !== expected.length
  )
    throw new Error("区域境界データが不足しています");
  // The generator preserves the overview order within each file.
  const features = value.features;
  return expected.map(({ properties, bbox, zonePrefectureLines, coastalDisplay }, index) => {
    const feature = features[index];
    if (
      !isRecord(feature) ||
      feature.type !== "Feature" ||
      feature.id !== properties.areaId ||
      !validGeometry(feature.geometry) ||
      !validRuns(feature.municipal) ||
      !validRuns(feature.prefectural) ||
      !validZonePrefectureLines(feature.zonePrefectureLines) ||
      (feature.zonePrefectureLines === undefined) !== (zonePrefectureLines === undefined) ||
      // Line-only detail for a coastal face carries the clipped fill,
      // which may be a MultiPolygon with bounds inside the bbox.
      (properties.kind === "station" &&
        feature.geometry.type !== "Polygon" &&
        coastalDisplay?.fill?.type !== "MultiPolygon") ||
      (geometryBounds(feature.geometry).some((v, i) => v !== bbox[i]) &&
        !(
          coastalDisplay?.fill &&
          geometryBounds(feature.geometry).every(
            (v, i) => v === geometryBounds(coastalDisplay.fill!)[i],
          )
        ))
    )
      throw new Error("区域境界データの形式が不正です");
    return {
      id: properties.areaId,
      newGeometry: feature.geometry,
      municipal: feature.municipal,
      prefectural: feature.prefectural,
      zonePrefectureLines: feature.zonePrefectureLines,
    };
  });
}

export function displayFeatures(area: OverviewArea, geometry = area.geometry): Feature[] {
  const { kind, areaId } = area.properties;
  const { displayCount, displayMedian } = area.priceSource ?? area.properties;
  const properties = { kind, areaId, displayCount, displayMedian };
  const c = area.coastalDisplay;
  if (!c) return [{ type: "Feature", id: areaId, properties, geometry }];
  const features: Feature[] = [];
  if (c.fill)
    features.push({
      type: "Feature",
      id: areaId,
      properties: { ...properties, clipped: true },
      geometry: c.fill,
    });
  if (c.outline)
    features.push({
      type: "Feature",
      id: "outline:" + areaId,
      properties: { kind: kind + "-edge" },
      geometry: c.outline,
    });
  return features;
}

// Resolve references after validation. Keep the original statistics for
// checking the point file, and never follow a chain of empty zones.
export function resolveMergedAreas(areas: OverviewArea[]) {
  const byId = new Map(areas.map((a) => [a.properties.areaId, a.properties]));
  return areas.map((a) => {
    if (a.mergedInto === undefined) return a;
    const target = byId.get(a.mergedInto);
    if (
      !target ||
      target.kind === "outside" ||
      target.kind !== a.properties.kind ||
      !target.displayCount ||
      a.properties.displayCount ||
      !a.fullResolution
    )
      throw new Error("駅圏の統合先が不正です");
    return { ...a, priceSource: target };
  });
}
