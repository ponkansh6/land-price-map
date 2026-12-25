import type { FeatureCollection, MultiLineString } from "geojson";
import { validPosition, isRecord } from "./geometry.ts";
export const RAIL_VERSION = 2;
export const railClasses = ["regular", "limitedExpress", "shinkansen"] as const;
export type RailClass = (typeof railClasses)[number];
export function validRailLine(line: unknown): line is number[][] {
  return (
    Array.isArray(line) &&
    line.length >= 2 &&
    line.every((p) => validPosition(p) && p.length === 2) &&
    line.some(([x, y]) => x !== line[0][0] || y !== line[0][1])
  );
}
export function readRailways(data: unknown): FeatureCollection<MultiLineString> {
  if (
    isRecord(data) &&
    data.type === "FeatureCollection" &&
    data.version === RAIL_VERSION &&
    Array.isArray(data.features) &&
    data.features.length === railClasses.length
  ) {
    if (
      data.features.every((f, i) => {
        const lines = f?.geometry?.coordinates;
        return (
          f?.properties?.railClass === railClasses[i] &&
          f?.type === "Feature" &&
          f.geometry?.type === "MultiLineString" &&
          Array.isArray(lines) &&
          lines.length &&
          lines.every(validRailLine)
        );
      })
    )
      return data as unknown as FeatureCollection<MultiLineString>;
  }
  throw new Error("鉄道データが不正です");
}
