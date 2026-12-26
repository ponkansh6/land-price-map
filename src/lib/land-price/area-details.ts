import type { Feature, Polygon, MultiPolygon, LineString, MultiLineString } from "geojson";
import type { AreaFeature } from "./jr-zones.ts";
import { isRecord, validGeometry, validPosition } from "./geometry.ts";
import { SCHEMA_VERSION } from "./schema.ts";

export type Bounds = [number, number, number, number];
export type OverviewArea = AreaFeature & {
  bbox: Bounds;
  coastalDisplay?: {
    fill: Polygon | MultiPolygon | null;
    outline: LineString | MultiLineString | null;
  };
  municipal?: number[];
  prefectural?: number[];
  fullResolution?: true;
};

function validRuns(runs: unknown): boolean {
  return (
    runs === undefined ||
    (Array.isArray(runs) &&
      runs.length % 2 === 0 &&
      runs.every((n, i) => Number.isSafeInteger(n) && n >= 0 && (!i || n > runs[i - 1])))
  );
}

export function hasBounds(area: AreaFeature): area is OverviewArea {
  const marked = area as OverviewArea;
  if (!validRuns(marked.municipal) || !validRuns(marked.prefectural)) return false;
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

export function geometryBounds(geometry: AreaFeature["geometry"]): Bounds {
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [x, y] of ring) {
        bounds[0] = Math.min(bounds[0], x);
        bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x);
        bounds[3] = Math.max(bounds[3], y);
      }
    }
  }
  return bounds;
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
  return expected.map(({ properties, bbox }, index) => {
    const feature = features[index];
    if (
      !isRecord(feature) ||
      feature.type !== "Feature" ||
      feature.id !== properties.areaId ||
      !validGeometry(feature.geometry) ||
      (properties.kind === "station" && feature.geometry.type !== "Polygon") ||
      geometryBounds(feature.geometry).some((v, i) => v !== bbox[i])
    )
      throw new Error("区域境界データの形式が不正です");
    return { id: properties.areaId, newGeometry: feature.geometry };
  });
}

export function displayFeatures(area: OverviewArea, geometry = area.geometry): Feature[] {
  const { kind, areaId, displayCount, displayMedian } = area.properties;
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
