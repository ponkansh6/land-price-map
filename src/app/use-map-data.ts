import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasBounds, resolveMergedAreas, type OverviewArea } from "@/lib/land-price/area-details";
import { buildAreaIndex, buildPointIndex } from "@/lib/land-price/map-index";
import {
  isAreasCollection,
  isPointsCollection,
  type PointFeature,
} from "@/lib/land-price/collections";
import { SCHEMA_VERSION } from "@/lib/land-price/schema";
export type LoadState = "idle" | "loading" | "ready" | "error";
export const DATA_SUFFIX = `${process.env.NODE_ENV === "production" ? ".br" : ""}?v=${SCHEMA_VERSION}&wide=15-no-wards&outside=2`;
export const AREA_SUFFIX = DATA_SUFFIX + "&coast=1&merge=1&geometry=200&zonePref=1";
export const DATA_URL = `/data/2026/area-overview.geojson${AREA_SUFFIX}`;
const POINTS_URL = `/data/2026/points.geojson${DATA_SUFFIX}`;
export function useMapData(zoom: number, selectedAreaId?: string) {
  const areasRef = useRef<OverviewArea[]>([]);
  const pointsRef = useRef<PointFeature[]>([]);
  const pointsLoadedRef = useRef(false);
  const pointsLoadingRef = useRef(false);
  const [areas, setAreas] = useState<OverviewArea[]>([]);
  const [points, setPoints] = useState<PointFeature[]>([]);
  const [pointsLoaded, setPointsLoaded] = useState(false);
  const [areasState, setAreasState] = useState<LoadState>("loading");
  const [areasError, setAreasError] = useState<string | null>(null);
  const [pointsState, setPointsState] = useState<LoadState>("idle");
  const [pointsError, setPointsError] = useState<string | null>(null);
  useEffect(() => {
    areasRef.current = areas;
  }, [areas]);
  useEffect(() => {
    pointsRef.current = points;
  }, [points]);

  const areaIndex = useMemo(() => buildAreaIndex(areas), [areas]);
  const pointIndex = useMemo(() => buildPointIndex(points), [points]);
  const selectedArea = selectedAreaId ? (areaIndex.byId.get(selectedAreaId) ?? null) : null;
  const indexRef = useRef({ areaIndex, pointIndex });
  useEffect(() => {
    indexRef.current = { areaIndex, pointIndex };
  }, [areaIndex, pointIndex]);
  const loadAreas = useCallback(async (signal?: AbortSignal) => {
    setAreasState("loading");
    setAreasError(null);
    try {
      const res = await fetch(DATA_URL, { signal });
      if (!res.ok) throw new Error(`区域データの取得に失敗しました (${res.status})`);
      const json: unknown = await res.json();
      if (!isAreasCollection(json)) throw new Error("区域データの形式が不正です");
      const features = json.features;
      if (!features.every(hasBounds)) throw new Error("区域の範囲が不正です");
      if (!signal?.aborted) {
        setAreas(resolveMergedAreas(features));
        setAreasState("ready");
      }
      return features;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return null;
      if (!signal?.aborted) {
        setAreasState("error");
        setAreasError("区域データの読み込みに失敗しました。");
      }
      return null;
    }
  }, []);

  const loadPoints = useCallback(async (signal?: AbortSignal) => {
    if (pointsLoadedRef.current) return pointsRef.current;
    if (pointsLoadingRef.current) return pointsRef.current;
    pointsLoadingRef.current = true;
    setPointsState("loading");
    setPointsError(null);
    try {
      const res = await fetch(POINTS_URL, { signal });
      if (!res.ok) throw new Error(`地点データの取得に失敗しました (${res.status})`);
      const json: unknown = await res.json();
      if (!isPointsCollection(json, areasRef.current))
        throw new Error("地点データの形式が不正です");
      const features = json.features;
      if (!signal?.aborted) {
        pointsRef.current = features;
        pointsLoadedRef.current = true;
        setPoints(features);
        setPointsLoaded(true);
        setPointsState("ready");
      }
      return features;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return null;
      if (!signal?.aborted) {
        setPointsState("error");
        setPointsError("地点データの読み込みに失敗しました。");
      }
      return null;
    } finally {
      pointsLoadingRef.current = false;
    }
  }, []);

  // Load on selection even at national zoom. Wait for areas to validate both files together.
  useEffect(() => {
    if (areasState !== "ready" || pointsState !== "idle") return;
    if (zoom < 9 && !(selectedArea?.priceSource ?? selectedArea?.properties)?.count) return;
    const timer = window.setTimeout(() => void loadPoints(), 0);
    return () => window.clearTimeout(timer);
  }, [areasState, pointsState, zoom, selectedArea, loadPoints]);

  useEffect(() => {
    const ac = new AbortController();
    const timer = window.setTimeout(() => void loadAreas(ac.signal), 0);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [loadAreas]);
  return {
    areas,
    points,
    pointsLoaded,
    areasState,
    areasError,
    pointsState,
    pointsError,
    loadAreas,
    loadPoints,
    areaIndex,
    pointIndex,
    indexRef,
    selectedArea,
  };
}
