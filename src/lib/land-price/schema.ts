export const JR_STATION_LIMIT = 800;
export const SCHEMA_VERSION = 4;

export type Assignment =
  | { kind: "station"; areaId: string; stationId: string; stationName: string }
  | { kind: "outside"; areaId: string; code: string };

export type Stats = {
  median: number | null;
  count: number;
  l01Count: number;
  l02Count: number;
};

export function stationAreaId(stationId: string): string {
  return `station:${stationId}`;
}
export function outsideAreaId(code: string): string {
  return `outside:${code}`;
}
