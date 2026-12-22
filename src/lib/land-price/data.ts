import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

export type LandPoint = {
  id: string;
  code: string;
  address: string;
  price: number;
  coordinates: [number, number];
};

export type AreaProperties = {
  code: string;
  name: string;
  zone?: "inside" | "outside";
  stationId?: string | null;
  stationName?: string | null;
  median: number | null;
  count: number;
  totalMedian?: number | null;
  totalCount?: number;
};

export type PointProperties = {
  id: string;
  code: string;
  address: string;
  price: number;
  zone?: "inside" | "outside";
  stationId?: string | null;
  stationName?: string | null;
};

export function validateGeneratedData(codes: string[], unmatchedCodes: string[]): void {
  if (codes.length === 0) throw new Error("住宅地データが空です");
  if (unmatchedCodes.length > 0)
    throw new Error(`行政区域に結合できません: ${unmatchedCodes.join(", ")}`);
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function pushReason(reasons: Map<string, number>, reason: string): void {
  reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
}

function formatReasons(reasons: Map<string, number>): string {
  return [...reasons.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "ja"))
    .map(([reason, count]) => `${reason} ${count}件`)
    .join("、");
}

export function extractResidentialPoints(input: unknown): LandPoint[] {
  if (!isRecord(input) || input.type !== "FeatureCollection" || !Array.isArray(input.features)) {
    throw new Error("不正な住宅地データ 1件: FeatureCollectionではない 1件");
  }

  const reasons = new Map<string, number>();
  const seenIds = new Set<string>();
  const points: LandPoint[] = [];

  for (const feature of input.features) {
    if (!isRecord(feature)) {
      pushReason(reasons, "feature不正");
      continue;
    }
    const properties = isRecord(feature.properties) ? feature.properties : null;
    const geometry = isRecord(feature.geometry) ? feature.geometry : null;
    const kind = properties?.L01_002;
    if (kind !== "000") {
      continue;
    }

    let invalid = false;
    const code = properties?.L01_001;
    const serial = properties?.L01_003;
    const year = properties?.L01_007;
    const price = properties?.L01_008;
    const address = properties?.L01_025;
    const coords =
      geometry?.type === "Point" && Array.isArray(geometry.coordinates)
        ? geometry.coordinates
        : null;
    const lon = coords?.[0];
    const lat = coords?.[1];

    if (typeof code !== "string" || !/^\d{5}$/.test(code)) {
      pushReason(reasons, "コード欠落");
      invalid = true;
    }
    if (!isNonEmptyString(serial)) {
      pushReason(reasons, "連番欠落");
      invalid = true;
    }
    if (year !== 2026) {
      pushReason(reasons, "不正年");
      invalid = true;
    }
    if (!isFiniteNumber(price) || !Number.isInteger(price) || price <= 0) {
      if (isFiniteNumber(price) && !Number.isInteger(price)) {
        pushReason(reasons, "小数価格");
      } else if (isFiniteNumber(price) && price < 0) {
        pushReason(reasons, "負価格");
      } else if (isFiniteNumber(price) && price === 0) {
        pushReason(reasons, "非正価格");
      } else {
        pushReason(reasons, "価格不正");
      }
      invalid = true;
    }
    if (!isNonEmptyString(address)) {
      pushReason(reasons, "住所欠落");
      invalid = true;
    }
    if (
      !isFiniteNumber(lon) ||
      !isFiniteNumber(lat) ||
      lon < 122 ||
      lon > 154 ||
      lat < 20 ||
      lat > 46
    ) {
      pushReason(reasons, "不正座標");
      invalid = true;
    }

    if (invalid) continue;

    const id = `${code}-${kind}-${serial}`;
    if (seenIds.has(id)) {
      pushReason(reasons, "重複ID");
      continue;
    }
    seenIds.add(id);
    points.push({
      id,
      code: code as string,
      address: (address as string).trim(),
      price: price as number,
      coordinates: [lon as number, lat as number],
    });
  }

  if (reasons.size > 0) {
    const total = [...reasons.values()].reduce((a, b) => a + b, 0);
    throw new Error(`不正な住宅地データ ${total}件: ${formatReasons(reasons)}`);
  }

  points.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return points;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarizeByCode(
  points: LandPoint[],
): Map<string, { median: number; count: number }> {
  const grouped = new Map<string, number[]>();
  for (const point of points) {
    const list = grouped.get(point.code);
    if (list) list.push(point.price);
    else grouped.set(point.code, [point.price]);
  }
  const out = new Map<string, { median: number; count: number }>();
  for (const [code, prices] of grouped) {
    const m = median(prices);
    if (m === null) continue;
    out.set(code, { median: m, count: prices.length });
  }
  return out;
}

type AreaFeature = {
  type: "Feature";
  geometry: Polygon | MultiPolygon;
  properties: AreaProperties;
};

function nameFromProperties(properties: UnknownRecord): string {
  const parts = ["N03_001", "N03_003", "N03_004", "N03_005"]
    .map((key) => properties[key])
    .filter((value): value is string => isNonEmptyString(value))
    .map((value) => value.trim());
  return parts.join("");
}

function isPolygonCoords(value: unknown): value is Polygon["coordinates"] {
  return Array.isArray(value);
}

function isMultiPolygonCoords(value: unknown): value is MultiPolygon["coordinates"] {
  return Array.isArray(value);
}

export function joinAreas(
  boundaryInput: unknown,
  summaries: Map<string, { median: number; count: number }>,
): { areas: FeatureCollection<Polygon | MultiPolygon, AreaProperties>; unmatchedCodes: string[] } {
  if (
    !isRecord(boundaryInput) ||
    boundaryInput.type !== "FeatureCollection" ||
    !Array.isArray(boundaryInput.features)
  ) {
    throw new Error("不正な行政区域データ: FeatureCollectionではない");
  }

  const byCode = new Map<string, { name: string; polygons: Polygon["coordinates"][] }>();
  const noCodeFeatures: AreaFeature[] = [];
  const seenCodes = new Set<string>();

  for (const feature of boundaryInput.features) {
    if (!isRecord(feature) || !isRecord(feature.geometry) || !isRecord(feature.properties))
      continue;
    const geometry = feature.geometry;
    const properties = feature.properties;
    const codeRaw = properties.N03_007;
    const code = typeof codeRaw === "string" ? codeRaw.trim() : "";
    const name = nameFromProperties(properties);

    let polygons: Polygon["coordinates"][] = [];
    if (geometry.type === "Polygon" && isPolygonCoords(geometry.coordinates)) {
      polygons = [geometry.coordinates as Polygon["coordinates"]];
    } else if (geometry.type === "MultiPolygon" && isMultiPolygonCoords(geometry.coordinates)) {
      polygons = geometry.coordinates as Polygon["coordinates"][];
    } else {
      continue;
    }

    if (!code) {
      noCodeFeatures.push({
        type: "Feature",
        geometry:
          polygons.length === 1
            ? { type: "Polygon", coordinates: polygons[0] }
            : { type: "MultiPolygon", coordinates: polygons },
        properties: { code: "", name, median: null, count: 0 },
      });
      continue;
    }

    seenCodes.add(code);
    const existing = byCode.get(code);
    if (existing) {
      existing.polygons.push(...polygons);
      if (!existing.name && name) existing.name = name;
    } else {
      byCode.set(code, { name, polygons: [...polygons] });
    }
  }

  const features: AreaFeature[] = [];
  for (const [code, value] of byCode) {
    const summary = summaries.get(code);
    const geometry: Polygon | MultiPolygon =
      value.polygons.length === 1
        ? { type: "Polygon", coordinates: value.polygons[0] }
        : { type: "MultiPolygon", coordinates: value.polygons };
    features.push({
      type: "Feature",
      geometry,
      properties: {
        code,
        name: value.name,
        median: summary ? summary.median : null,
        count: summary ? summary.count : 0,
      },
    });
  }

  features.sort((a, b) => {
    if (a.properties.code === "" && b.properties.code === "") return 0;
    if (a.properties.code === "") return 1;
    if (b.properties.code === "") return -1;
    return a.properties.code.localeCompare(b.properties.code, "en");
  });

  // no-code features go after coded ones
  noCodeFeatures.sort((a, b) => a.properties.name.localeCompare(b.properties.name, "ja"));
  features.push(...noCodeFeatures);

  const unmatchedCodes = [...summaries.keys()]
    .filter((code) => !seenCodes.has(code))
    .sort((a, b) => a.localeCompare(b, "en"));

  return {
    areas: { type: "FeatureCollection", features },
    unmatchedCodes,
  };
}

export function buildPointsGeoJson(points: LandPoint[]): FeatureCollection<Point, PointProperties> {
  return {
    type: "FeatureCollection",
    features: points.map((point) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: point.coordinates },
      properties: {
        id: point.id,
        code: point.code,
        address: point.address,
        price: point.price,
      },
    })),
  };
}
