import distance from "@turf/distance";
import type { PointFeature } from "./collections.ts";
import type { AreaFeature, AssignedPoint, StationAreaProperties } from "./jr-zones.ts";
import { WALK_RADIUS_METERS } from "./jr-zones.ts";

export type SupplementReuseResult = {
  reusedStationIds: string[];
  skippedStationIds: string[];
  addedStationIds: string[];
  deletedStationIds: string[];
};

type StationProps = StationAreaProperties;
const stationProps = (areas: AreaFeature[]) =>
  new Map(
    areas
      .filter((a) => a.properties.kind === "station")
      .map((a) => [(a.properties as StationProps).stationId, a.properties as StationProps]),
  );
const center = (p: StationProps): [number, number] => [p.centerLon, p.centerLat];

/**
 * Plan 12 section 5.2: carry trade supplements over only for surviving
 * stations whose trade assignment cannot have changed. A station within
 * twice the walk radius of an added or deleted station center may share
 * trades with it, so it falls back to public points only. Public point
 * facts and station centers must be identical, or generation stops.
 */
export function reuseUnaffectedSupplements(args: {
  oldAreas: AreaFeature[];
  oldPoints: PointFeature[];
  newAreas: AreaFeature[];
  newPoints: AssignedPoint[];
}): SupplementReuseResult {
  const { oldAreas, oldPoints, newAreas, newPoints } = args;
  const oldFact = new Map(
    oldPoints.map((f) => [
      f.properties.id,
      `${f.properties.price}|${f.properties.source}|${f.geometry.coordinates.join(",")}`,
    ]),
  );
  if (
    oldFact.size !== newPoints.length ||
    newPoints.some((p) => oldFact.get(p.id) !== `${p.price}|${p.source}|${p.coordinates.join(",")}`)
  )
    throw new Error("公的地点の原本が旧データと一致しません");

  const oldStations = stationProps(oldAreas);
  const newStations = stationProps(newAreas);
  const addedStationIds = [...newStations.keys()].filter((id) => !oldStations.has(id));
  const deletedStationIds = [...oldStations.keys()].filter((id) => !newStations.has(id));
  for (const [id, next] of newStations) {
    const prev = oldStations.get(id);
    if (prev && (prev.centerLon !== next.centerLon || prev.centerLat !== next.centerLat))
      throw new Error(`駅の代表点が変わっています: ${id}`);
  }
  const changedCenters = [
    ...addedStationIds.map((id) => center(newStations.get(id)!)),
    ...deletedStationIds.map((id) => center(oldStations.get(id)!)),
  ];
  const oldStationPoints = new Map<string, string[]>();
  for (const f of oldPoints) {
    if (f.properties.kind !== "station") continue;
    const list = oldStationPoints.get(f.properties.areaId) ?? [];
    list.push(f.properties.id);
    oldStationPoints.set(f.properties.areaId, list);
  }
  const newStationPoints = new Map<string, string[]>();
  for (const p of newPoints) {
    if (p.kind !== "station") continue;
    const list = newStationPoints.get(p.areaId) ?? [];
    list.push(p.id);
    newStationPoints.set(p.areaId, list);
  }

  const copies: { next: StationProps; prev: StationProps }[] = [];
  const skippedStationIds: string[] = [];
  for (const [id, prev] of oldStations) {
    if (prev.tradeCount <= 0) continue;
    const next = newStations.get(id);
    if (!next) continue;
    const nearChanged = changedCenters.some(
      (c) => distance(center(prev), c, { units: "meters" }) <= 2 * WALK_RADIUS_METERS,
    );
    const samePoints =
      JSON.stringify([...(oldStationPoints.get(prev.areaId) ?? [])].sort()) ===
      JSON.stringify([...(newStationPoints.get(next.areaId) ?? [])].sort());
    const sameStats =
      prev.count === next.count &&
      prev.median === next.median &&
      prev.l01Count === next.l01Count &&
      prev.l02Count === next.l02Count;
    if (nearChanged || !samePoints || !sameStats) skippedStationIds.push(id);
    else copies.push({ next, prev });
  }
  for (const { next, prev } of copies) {
    next.displayCount = prev.displayCount;
    next.displayMedian = prev.displayMedian;
    next.tradeCount = prev.tradeCount;
    next.tradeWindowQuarters = prev.tradeWindowQuarters;
    next.tradeEnd = prev.tradeEnd;
    next.tradeAdjustment = prev.tradeAdjustment;
  }
  return {
    reusedStationIds: copies.map((c) => c.next.stationId),
    skippedStationIds,
    addedStationIds,
    deletedStationIds,
  };
}
