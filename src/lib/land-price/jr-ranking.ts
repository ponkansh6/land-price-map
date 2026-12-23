import type { Station } from "./jr-stations.ts";
import { JR_STATION_LIMIT } from "./schema.ts";

export type RankedStation = Station & {
  rank: number;
  passengersPerDay: number;
  passengerYear: 2024;
};

type RankStats = { jrGroups: number; excludedRows: number };
type RankResult = { stations: RankedStation[]; stats: RankStats };

export type PassengerTotal = { stationId: string; name: string; passengers: number };

/** S12_005: 1/2 = JR, 3/4/5 = non-JR (verified on S12-25). Unknown values stop generation. */
export const JR_COMPANIES: ReadonlySet<number> = new Set([1, 2]);
export const NON_JR_COMPANIES: ReadonlySet<number> = new Set([3, 4, 5]);

type UnknownRecord = Record<string, unknown>;
function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function toId(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return String(value).padStart(6, "0");
  }
  if (typeof value === "string" && value.trim()) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return trimmed.padStart(6, "0");
    return trimmed;
  }
  return null;
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    Number.isSafeInteger(value)
  );
}

/**
 * Sum representative, has-data rows per station group for the given
 * companies. Non-representative / no-data / zero rows are excluded and
 * counted; invalid values on valid rows stop generation with diagnostics.
 */
function collectTotals(
  input: unknown,
  companies: ReadonlySet<number>,
  label: string,
): { totals: Map<string, { name: string; passengers: number }>; excludedRows: number } {
  if (!isRecord(input) || input.type !== "FeatureCollection" || !Array.isArray(input.features)) {
    throw new Error("不正な乗降客数データ: FeatureCollectionではない");
  }

  const totals = new Map<string, { name: string; passengers: number }>();
  let excludedRows = 0;

  for (const feature of input.features) {
    if (!isRecord(feature) || !isRecord(feature.properties)) {
      excludedRows++;
      continue;
    }
    const p = feature.properties;
    const company = p.S12_005;
    if (
      typeof company !== "number" ||
      (!JR_COMPANIES.has(company) && !NON_JR_COMPANIES.has(company))
    ) {
      throw new Error(`未知の事業者区分です: S12_005=${String(company)}`);
    }
    if (!companies.has(company)) continue;

    const representative = p.S12_058;
    const hasData = p.S12_059;
    const passengers = p.S12_061;
    const id = toId(p.S12_001g);
    const name = typeof p.S12_001 === "string" ? p.S12_001.trim() : "";

    if (representative !== 1 || hasData !== 1) {
      excludedRows++;
      continue;
    }

    if (!isSafeNonNegativeInt(passengers)) {
      throw new Error(`不正な乗降客数: ${id ?? "ID欠落"} (${String(passengers)})`);
    }
    if (passengers <= 0) {
      excludedRows++;
      continue;
    }
    if (!id) {
      throw new Error(`${label}乗降客数データにID欠落の有効行があります`);
    }
    if (!name) {
      throw new Error(`${label}乗降客数データに駅名欠落があります: ${id}`);
    }

    const existing = totals.get(id);
    if (existing) {
      if (existing.name !== name) {
        throw new Error(
          `${label}乗降客数データの駅名が不一致です: ${id} (${existing.name} / ${name})`,
        );
      }
      const sum = existing.passengers + passengers;
      if (!Number.isSafeInteger(sum)) {
        throw new Error(`${label}乗降客数の合算が安全な整数を超えました: ${id}`);
      }
      existing.passengers = sum;
    } else {
      totals.set(id, { name, passengers });
    }
  }
  return { totals, excludedRows };
}

/** Non-JR passenger totals per station group (no top-N cut). */
export function nonJrPassengerTotals(input: unknown): {
  totals: PassengerTotal[];
  excludedRows: number;
} {
  const { totals, excludedRows } = collectTotals(input, NON_JR_COMPANIES, "非JR");
  return {
    totals: [...totals.entries()].map(([stationId, v]) => ({ stationId, ...v })),
    excludedRows,
  };
}

export function rankJrStations(
  input: unknown,
  stations: Station[],
  limit = JR_STATION_LIMIT,
): RankResult {
  const { totals, excludedRows } = collectTotals(input, JR_COMPANIES, "JR");

  const ranked = [...totals.entries()]
    .map(([stationId, v]) => ({ stationId, ...v }))
    .filter((v) => v.passengers > 0)
    .sort((a, b) => b.passengers - a.passengers || a.stationId.localeCompare(b.stationId, "en"));

  if (ranked.length < limit) {
    throw new Error(`JR乗降客数の候補が不足しています: ${ranked.length}件 (必要${limit}件)`);
  }

  const top = ranked.slice(0, limit);
  const stationById = new Map(stations.map((s) => [s.stationId, s]));
  const result: RankedStation[] = top.map((item, index) => {
    const station = stationById.get(item.stationId);
    if (!station) {
      throw new Error(`JR乗降客数上位駅がN02にありません: ${item.stationId} (${item.name})`);
    }
    if (station.stationName !== item.name) {
      throw new Error(
        `JR乗降客数とN02の駅名が不一致です: ${item.stationId} (${item.name} / ${station.stationName})`,
      );
    }
    return {
      ...station,
      rank: index + 1,
      passengersPerDay: item.passengers,
      passengerYear: 2024,
    };
  });

  // ensure no duplicate station ids in result
  const seen = new Set<string>();
  for (const s of result) {
    if (seen.has(s.stationId)) throw new Error(`JR上位駅IDが重複しています: ${s.stationId}`);
    seen.add(s.stationId);
  }

  return { stations: result, stats: { jrGroups: totals.size, excludedRows } };
}
