import distance from "@turf/distance";
import type { PassengerTotal, RankedStation } from "./jr-ranking.ts";
import type { Station } from "./jr-stations.ts";
import { WALK_RADIUS_METERS, WIDE_RADIUS_METERS } from "./jr-zones.ts";
import type { Municipality } from "./municipalities.ts";
import { resolveStationLocations } from "./station-prefectures.ts";

export type SelectionAudit = {
  threshold: number;
  thresholdStationId: string;
  nonJrGroups: number;
  excludedBelowOrEqual: number;
  excludedSameIdAsJr: number;
  excludedTokyo: number;
  excludedNearJr: number;
  adoptedNonJr: number;
  nearJr: { stationId: string; jrStationId: string; distanceMeters: number }[];
};

export type StationSelection = {
  /** JR top-N plus adopted non-JR, display rank reassigned over all. */
  stations: RankedStation[];
  prefectures: Map<string, string>;
  wideIds: Set<string>;
  audit: SelectionAudit;
};

export function isNearBasisJr(distanceMeters: number, prefecture: string): boolean {
  return distanceMeters <= (prefecture === "14" ? WIDE_RADIUS_METERS : WALK_RADIUS_METERS);
}

/**
 * Plan 07: keep every JR top-N station; add non-JR stations outside Tokyo
 * whose passengers exceed the JR Nth station, excluding stations sharing a
 * JR station-group ID and stations within 1,200m (4,800m in Kanagawa) of a non-Tokyo JR top-N
 * station (fixed before additions). Exclusion
 * reasons are counted without overlap in the order passengers, same ID,
 * Tokyo, proximity. Display ranks are reassigned over all adopted stations.
 */
export function selectStations(args: {
  jrRanked: RankedStation[];
  jrStationIds: ReadonlySet<string>;
  nonJrTotals: PassengerTotal[];
  nonJrStations: Station[];
  municipalities: Municipality[];
}): StationSelection {
  const { jrRanked, jrStationIds, nonJrTotals, nonJrStations, municipalities } = args;
  if (jrRanked.length === 0) throw new Error("JR基準駅がありません");
  const thresholdStation = jrRanked[jrRanked.length - 1];
  const threshold = thresholdStation.passengersPerDay;

  const audit: SelectionAudit = {
    threshold,
    thresholdStationId: thresholdStation.stationId,
    nonJrGroups: nonJrTotals.length,
    excludedBelowOrEqual: 0,
    excludedSameIdAsJr: 0,
    excludedTokyo: 0,
    excludedNearJr: 0,
    adoptedNonJr: 0,
    nearJr: [],
  };

  const nonJrById = new Map(nonJrStations.map((s) => [s.stationId, s]));
  const candidates: { total: PassengerTotal; station: Station }[] = [];
  for (const total of nonJrTotals) {
    if (total.passengers <= threshold) {
      audit.excludedBelowOrEqual++;
      continue;
    }
    if (jrStationIds.has(total.stationId)) {
      audit.excludedSameIdAsJr++;
      continue;
    }
    const station = nonJrById.get(total.stationId);
    if (!station) {
      throw new Error(`非JR候補駅がN02にありません: ${total.stationId} (${total.name})`);
    }
    if (station.stationName !== total.name) {
      throw new Error(
        `非JR乗降客数とN02の駅名が不一致です: ${total.stationId} (${total.name} / ${station.stationName})`,
      );
    }
    candidates.push({ total, station });
  }

  // Prefectures for JR basis stations and candidates in one pass.
  const locations = resolveStationLocations(
    [...jrRanked, ...candidates.map((c) => c.station)],
    municipalities,
  );

  const prefectures = new Map([...locations].map(([id, location]) => [id, location.prefecture]));
  // Basis set: non-Tokyo JR top-N stations, fixed before additions.
  const basis = jrRanked.filter((s) => prefectures.get(s.stationId) !== "13");
  const grid = new Map<string, RankedStation[]>();
  const cell = (lon: number, lat: number) => `${Math.floor(lon * 10)},${Math.floor(lat * 10)}`;
  for (const station of basis) {
    const key = cell(station.coordinates[0], station.coordinates[1]);
    const list = grid.get(key) ?? [];
    list.push(station);
    grid.set(key, list);
  }
  const basisNear = (coordinates: [number, number]): RankedStation[] => {
    const cx = Math.floor(coordinates[0] * 10);
    const cy = Math.floor(coordinates[1] * 10);
    const out: RankedStation[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) out.push(...(grid.get(`${cx + dx},${cy + dy}`) ?? []));
    return out;
  };

  const adopted: RankedStation[] = [];
  for (const { total, station } of candidates) {
    if (prefectures.get(station.stationId) === "13") {
      audit.excludedTokyo++;
      continue;
    }
    let nearest: { jrStationId: string; distanceMeters: number } | null = null;
    for (const jr of basisNear(station.coordinates)) {
      const meters = distance(station.coordinates, jr.coordinates, { units: "meters" });
      if (!nearest || meters < nearest.distanceMeters)
        nearest = { jrStationId: jr.stationId, distanceMeters: meters };
    }
    if (nearest && isNearBasisJr(nearest.distanceMeters, prefectures.get(station.stationId)!)) {
      audit.excludedNearJr++;
      audit.nearJr.push({ stationId: station.stationId, ...nearest });
      continue;
    }
    adopted.push({
      ...station,
      rank: 0,
      passengersPerDay: total.passengers,
      passengerYear: 2024,
    });
  }
  audit.adoptedNonJr = adopted.length;

  const stations = [...jrRanked.map((s) => ({ ...s })), ...adopted]
    .sort(
      (a, b) =>
        b.passengersPerDay - a.passengersPerDay || a.stationId.localeCompare(b.stationId, "en"),
    )
    .map((s, index) => ({ ...s, rank: index + 1 }));

  const seenIds = new Set<string>();
  const seenCoords = new Map<string, string>();
  for (const station of stations) {
    if (seenIds.has(station.stationId))
      throw new Error(`採用駅IDが重複しています: ${station.stationId}`);
    seenIds.add(station.stationId);
    const coordKey = station.coordinates.join(",");
    const other = seenCoords.get(coordKey);
    if (other)
      throw new Error(`採用駅の代表座標が完全一致しています: ${other} / ${station.stationId}`);
    seenCoords.set(coordKey, station.stationId);
  }

  const adoptedPrefectures = new Map(
    stations.map((s) => [s.stationId, prefectures.get(s.stationId)!]),
  );
  return {
    stations,
    prefectures: adoptedPrefectures,
    wideIds: new Set(
      stations.filter((s) => !locations.get(s.stationId)!.inTokyo23).map((s) => s.stationId),
    ),
    audit,
  };
}
