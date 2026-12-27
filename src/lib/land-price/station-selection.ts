import distance from "@turf/distance";
import type { PassengerTotal, RankedStation } from "./jr-ranking.ts";
import type { Station } from "./jr-stations.ts";
import { WALK_RADIUS_METERS, WIDE_RADIUS_METERS } from "./jr-zones.ts";
import type { Municipality } from "./municipalities.ts";
import { resolveStationLocations } from "./station-prefectures.ts";
import { NON_JR_THRESHOLD_RANK } from "./schema.ts";

export type SelectionAudit = {
  /** Passengers of the JR threshold-rank station (non-drawn-route non-JR). */
  threshold: number;
  thresholdStationId: string;
  /** Passengers of the last JR station (drawn-route non-JR). */
  drawnThreshold: number;
  drawnThresholdStationId: string;
  nonJrGroups: number;
  excludedBelowOrEqual: number;
  excludedSameIdAsJr: number;
  excludedTokyo: number;
  excludedNearJr: number;
  adoptedNonJr: number;
  nearJr: { stationId: string; jrStationId: string; distanceMeters: number }[];
  /** Near-zone stations adopted by the drawn-route exception (plan 12). */
  nearJrExceptions: {
    stationId: string;
    jrStationId: string;
    distanceMeters: number;
    passengers: number;
    jrPassengers: number;
  }[];
};

export type StationSelection = {
  /** JR top-N plus adopted non-JR, display rank reassigned over all. */
  stations: RankedStation[];
  prefectures: Map<string, string>;
  wideIds: Set<string>;
  audit: SelectionAudit;
};

const WIDE_EXCLUSION_COUNT = 15;

// Count all selected neighbours, including those without their own wide zone.
export function selectWideStationIds(stations: readonly RankedStation[]): Set<string> {
  const counts = stations.map(() => 0);
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      if (
        distance(stations[i].coordinates, stations[j].coordinates, { units: "meters" }) <=
        WIDE_RADIUS_METERS
      ) {
        counts[i]++;
        counts[j]++;
      }
    }
  }
  return new Set(
    stations.filter((_, i) => counts[i] < WIDE_EXCLUSION_COUNT).map((s) => s.stationId),
  );
}

export function isNearBasisJr(distanceMeters: number, prefecture: string): boolean {
  return distanceMeters <= (prefecture === "14" ? WIDE_RADIUS_METERS : WALK_RADIUS_METERS);
}

/**
 * Plan 12: keep every JR top-1,000 station; add non-JR stations outside
 * Tokyo whose passengers exceed the JR 800th station, or the JR 1,000th
 * station when a drawn railway route serves the station. Stations sharing
 * a JR station-group ID are excluded, as are stations within 1,200m
 * (4,800m in Kanagawa) of a non-Tokyo JR top-1,000 station (fixed before
 * additions) — unless a drawn route serves the station and its passengers
 * strictly exceed the nearest basis JR station. Exclusion reasons are
 * counted without overlap in the order passengers, same ID, Tokyo,
 * proximity. Display ranks are reassigned over all adopted stations.
 */
export function selectStations(args: {
  jrRanked: RankedStation[];
  jrStationIds: ReadonlySet<string>;
  nonJrTotals: PassengerTotal[];
  nonJrStations: Station[];
  municipalities: Municipality[];
  /** Station-group IDs served by a drawn non-JR route (plan 12). */
  drawnStationIds?: ReadonlySet<string>;
  /** JR rank whose passengers non-drawn-route non-JR must exceed. */
  thresholdRank?: number;
  /** JR rank whose passengers drawn-route non-JR must exceed. */
  drawnThresholdRank?: number;
}): StationSelection {
  const { jrRanked, jrStationIds, nonJrTotals, nonJrStations, municipalities } = args;
  const drawnStationIds = args.drawnStationIds ?? new Set<string>();
  const thresholdRank = args.thresholdRank ?? NON_JR_THRESHOLD_RANK;
  const drawnThresholdRank = args.drawnThresholdRank ?? jrRanked.length;
  for (const [label, rank] of [
    ["thresholdRank", thresholdRank],
    ["drawnThresholdRank", drawnThresholdRank],
  ] as const) {
    if (!Number.isInteger(rank) || rank < 1 || rank > jrRanked.length)
      throw new Error(`JR基準順位が範囲外です: ${label}=${rank} (JR ${jrRanked.length}駅)`);
  }
  if (drawnThresholdRank < thresholdRank)
    throw new Error(
      `描画路線の基準順位が非描画より上です: ${drawnThresholdRank} < ${thresholdRank}`,
    );
  const thresholdStation = jrRanked[thresholdRank - 1];
  const drawnThresholdStation = jrRanked[drawnThresholdRank - 1];

  const audit: SelectionAudit = {
    threshold: thresholdStation.passengersPerDay,
    thresholdStationId: thresholdStation.stationId,
    drawnThreshold: drawnThresholdStation.passengersPerDay,
    drawnThresholdStationId: drawnThresholdStation.stationId,
    nonJrGroups: nonJrTotals.length,
    excludedBelowOrEqual: 0,
    excludedSameIdAsJr: 0,
    excludedTokyo: 0,
    excludedNearJr: 0,
    adoptedNonJr: 0,
    nearJr: [],
    nearJrExceptions: [],
  };

  const nonJrById = new Map(nonJrStations.map((s) => [s.stationId, s]));
  const candidates: { total: PassengerTotal; station: Station }[] = [];
  for (const total of nonJrTotals) {
    const limit = drawnStationIds.has(total.stationId) ? audit.drawnThreshold : audit.threshold;
    if (total.passengers <= limit) {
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
    let nearest: {
      jrStationId: string;
      distanceMeters: number;
      jrPassengers: number;
    } | null = null;
    for (const jr of basisNear(station.coordinates)) {
      const meters = distance(station.coordinates, jr.coordinates, { units: "meters" });
      if (
        !nearest ||
        meters < nearest.distanceMeters ||
        (meters === nearest.distanceMeters && jr.stationId < nearest.jrStationId)
      )
        nearest = {
          jrStationId: jr.stationId,
          distanceMeters: meters,
          jrPassengers: jr.passengersPerDay,
        };
    }
    if (nearest && isNearBasisJr(nearest.distanceMeters, prefectures.get(station.stationId)!)) {
      const exception =
        drawnStationIds.has(station.stationId) && total.passengers > nearest.jrPassengers;
      if (!exception) {
        audit.excludedNearJr++;
        audit.nearJr.push({
          stationId: station.stationId,
          jrStationId: nearest.jrStationId,
          distanceMeters: nearest.distanceMeters,
        });
        continue;
      }
      audit.nearJrExceptions.push({
        stationId: station.stationId,
        jrStationId: nearest.jrStationId,
        distanceMeters: nearest.distanceMeters,
        passengers: total.passengers,
        jrPassengers: nearest.jrPassengers,
      });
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
  // Ward stations still count toward the density of neighbouring stations.
  const wideIds = selectWideStationIds(stations);
  for (const id of wideIds) if (locations.get(id)!.inTokyo23) wideIds.delete(id);
  return {
    stations,
    prefectures: adoptedPrefectures,
    wideIds,
    audit,
  };
}
