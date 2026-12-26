export const JR_STATION_LIMIT = 1000;
/** Non-drawn-route non-JR stations must exceed this JR rank (plan 12). */
export const NON_JR_THRESHOLD_RANK = 800;
export const SCHEMA_VERSION = 9;

export type Assignment =
  | { kind: "station"; areaId: string; stationId: string; stationName: string }
  | { kind: "wide"; areaId: string; stationId: string; stationName: string }
  | { kind: "outside"; areaId: string; code: string };

export type TradeAdjustment = "none" | "raw" | "time" | "time-level";

export type Stats = {
  median: number | null;
  count: number;
  l01Count: number;
  l02Count: number;
  /** Plan 05 display stats: equal display* when not supplemented. */
  displayCount: number;
  displayMedian: number | null;
  tradeCount: number;
  tradeWindowQuarters: 0 | 12 | 20;
  tradeEnd: string;
  tradeAdjustment: TradeAdjustment;
};

export function stationAreaId(stationId: string): string {
  return `station:${stationId}`;
}
export function wideAreaId(stationId: string): string {
  return `wide:${stationId}`;
}
export function outsideAreaId(code: string): string {
  return `outside:${code}`;
}
