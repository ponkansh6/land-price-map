"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preload } from "react-dom";
import type { GeoJSONSource } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { AreaFeature, AreaProperties } from "@/lib/land-price/jr-zones";
import {
  isAreasCollection,
  isPointsCollection,
  type PointFeature,
} from "@/lib/land-price/collections";
import { SCHEMA_VERSION } from "@/lib/land-price/schema";
import { bandForPrice, formatPrice, NO_DATA_COLOR } from "@/lib/land-price/bands";
import { borderFeatures } from "@/lib/land-price/borders";
import { hasBounds, type OverviewArea } from "@/lib/land-price/area-details";
import { createAreaLoader, type DetailState } from "./area-loader";
import { MapLegend } from "./map-legend";
import { buildMapStyle, INITIAL_BOUNDS } from "./map-layers";

import { RAIL_VERSION, readRailways } from "@/lib/land-price/railway-format";
const railUrl =
  "/data/2026/railway-overview.geojson" +
  (process.env.NODE_ENV === "production" ? ".br" : "") +
  "?v=rail-" +
  RAIL_VERSION;
let workerUrlSet = false;

type Selection = { areaId: string; pointId: string | null; fitBounds?: boolean } | null;
type LoadState = "idle" | "loading" | "ready" | "error";
type ListKind = "station" | "outside";

type MapInstance = import("maplibre-gl").Map;

const EMPTY_POINTS: FeatureCollection = { type: "FeatureCollection", features: [] };
const DATA_SUFFIX = `${process.env.NODE_ENV === "production" ? ".br" : ""}?v=${SCHEMA_VERSION}`;
const DATA_URL = `/data/2026/area-overview.geojson${DATA_SUFFIX}`;
const POINTS_URL = `/data/2026/points.geojson${DATA_SUFFIX}`;
const PAGE_SIZE = 40;

function compactLayout() {
  return window.matchMedia("(max-width: 900px)").matches;
}

function pointCountLabel(p: AreaProperties): string {
  return `${p.count}件（公示${p.l01Count}・基準地${p.l02Count}）`;
}
function tradePeriodLabel(p: AreaProperties): string {
  const years = p.tradeWindowQuarters === 12 ? "直近3年" : "直近5年";
  const [year, quarter] = [p.tradeEnd.slice(0, 4), p.tradeEnd.slice(5)];
  return `${years}（${year}年第${quarter}四半期まで）`;
}
function tradeAdjustmentLabel(p: AreaProperties): string {
  if (p.tradeAdjustment === "time") return "取引単価は地価公示の変動率で時点補正済み";
  if (p.tradeAdjustment === "time-level")
    return "取引単価は地価公示の変動率と価格水準の差で補正済み";
  return "過去の取引を時点補正なしで含みます";
}
function sourceLabel(source: "L01" | "L02"): string {
  return source === "L01" ? "地価公示" : "都道府県地価調査";
}
function showPoints(zoom: number, state: LoadState, loaded: boolean): boolean {
  return zoom >= 10 && state === "ready" && loaded;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function LandPriceMap() {
  preload(DATA_URL, { as: "fetch", crossOrigin: "anonymous" });
  const [limit, setLimit] = useState(PAGE_SIZE);
  const moreRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const loaderRef = useRef<ReturnType<typeof createAreaLoader> | null>(null);
  const areasRef = useRef<AreaFeature[]>([]);
  const pointsRef = useRef<PointFeature[]>([]);
  const pointsLoadedRef = useRef(false);
  const pointsLoadingRef = useRef(false);
  const selectionRef = useRef<Selection>(null);
  const reducedMotionRef = useRef(false);

  const [areas, setAreas] = useState<OverviewArea[]>([]);
  const [points, setPoints] = useState<PointFeature[]>([]);
  const [pointsLoaded, setPointsLoaded] = useState(false);
  const [areasState, setAreasState] = useState<LoadState>("loading");
  const [detailState, setDetailState] = useState<DetailState>("idle");
  const [areasError, setAreasError] = useState<string | null>(null);
  const [pointsState, setPointsState] = useState<LoadState>("idle");
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [areasDrawn, setAreasDrawn] = useState(false);
  const [zoom, setZoom] = useState(5);
  const [selection, setSelection] = useState<Selection>(null);
  const [detailHidden, setDetailHidden] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [query, setSearchText] = useState("");
  const setQuery = useCallback((text: string) => {
    setSearchText(text);
    setLimit(PAGE_SIZE);
  }, []);
  const [listKind, setListKind] = useState<ListKind>("station");

  const listButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const detailCloseRef = useRef<HTMLButtonElement | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);

  const reducedMotion = usePrefersReducedMotion();
  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);
  useEffect(() => {
    areasRef.current = areas;
  }, [areas]);
  useEffect(() => {
    pointsRef.current = points;
  }, [points]);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const selectedArea = useMemo(() => {
    if (!selection) return null;
    return areas.find((a) => a.properties.areaId === selection.areaId) ?? null;
  }, [selection, areas]);

  const selectedPoint = useMemo(() => {
    if (!selection?.pointId) return null;
    return points.find((p) => p.properties.id === selection.pointId) ?? null;
  }, [selection, points]);

  const selectedAreaId = selection?.areaId;
  const selectedPoints = useMemo(() => {
    if (!selectedAreaId) return [];
    return points
      .filter((p) => p.properties.areaId === selectedAreaId)
      .sort(
        (a, b) =>
          b.properties.price - a.properties.price ||
          a.properties.id.localeCompare(b.properties.id, "en"),
      );
  }, [points, selectedAreaId]);

  const filteredAreas = useMemo(() => {
    const q = query.normalize("NFKC").trim().toLocaleLowerCase("ja");
    const ofKind = areas.filter((a) => a.properties.kind === listKind);
    const list = q
      ? ofKind.filter((a) =>
          (a.properties.kind === "outside" ? a.properties.name : `${a.properties.stationName}駅`)
            .normalize("NFKC")
            .toLocaleLowerCase("ja")
            .includes(q),
        )
      : ofKind;
    return [...list].sort((a, b) => {
      if (a.properties.kind === "station" && b.properties.kind === "station")
        return a.properties.rank - b.properties.rank;
      if (a.properties.kind === "outside" && b.properties.kind === "outside")
        return a.properties.code.localeCompare(b.properties.code, "en");
      return 0;
    });
  }, [areas, query, listKind]);

  useEffect(() => {
    panelRef.current?.querySelector(".area-results")?.scrollTo(0, 0);
  }, [query, listKind]);

  useEffect(() => {
    const button = moreRef.current;
    if (!button || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLimit((n) => n + PAGE_SIZE);
      },
      { root: button.parentElement, rootMargin: "200px" },
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, [limit, filteredAreas]);

  const wideByStation = useMemo(() => {
    const map = new Map<string, AreaFeature>();
    for (const a of areas) if (a.properties.kind === "wide") map.set(a.properties.stationId, a);
    return map;
  }, [areas]);
  const selectedWide =
    selectedArea && selectedArea.properties.kind !== "outside"
      ? (wideByStation.get(selectedArea.properties.stationId) ?? null)
      : null;
  const selectedInner =
    selectedArea?.properties.kind === "wide"
      ? (areas.find(
          (a) =>
            a.properties.kind === "station" &&
            a.properties.stationId === (selectedArea.properties as { stationId: string }).stationId,
        ) ?? null)
      : null;

  const updateSelectionSource = useCallback(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource<GeoJSONSource>("selection");
    if (!src) return;
    const sel = selectionRef.current;
    if (!sel) {
      src.setData(EMPTY_POINTS);
      return;
    }
    if (sel.pointId) {
      const p = pointsRef.current.find((x) => x.properties.id === sel.pointId);
      src.setData(p ? { type: "FeatureCollection", features: [p] } : EMPTY_POINTS);
      return;
    }
    const a = areasRef.current.find((x) => x.properties.areaId === sel.areaId);
    const geometry = loaderRef.current?.geometries.get(sel.areaId) ?? a?.geometry;
    src.setData(
      geometry
        ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry }] }
        : EMPTY_POINTS,
    );
  }, [mapReady]);

  const refreshDetails = useCallback((map: MapInstance) => {
    const loader = loaderRef.current;
    if (!loader) return;
    const b = map.getBounds();
    loader.refresh(
      map.getZoom() >= 8 ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null,
      selectionRef.current?.areaId,
    );
  }, []);

  const applyZoomState = useCallback((map: MapInstance) => {
    setZoom(map.getZoom());
  }, []);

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
        setAreas(features);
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
    if (zoom < 9 && !selectedArea?.properties.count) return;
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

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let localMap: MapInstance | null = null;
    const init = async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled) return;
        if (!workerUrlSet) {
          ml.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
          workerUrlSet = true;
        }
        const container = containerRef.current;
        if (!container) return;
        const map = new ml.Map({
          container,
          style: buildMapStyle() as import("maplibre-gl").StyleSpecification,
          bounds: INITIAL_BOUNDS,
          fitBoundsOptions: { padding: 20 },
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          renderWorldCopies: false,
        });
        localMap = map;
        mapRef.current = map;
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");

        map.on("style.load", () => {
          if (cancelled) return;
          setMapReady(true);
          applyZoomState(map);
        });
        map.on("moveend", () => {
          if (cancelled) return;
          applyZoomState(map);
          refreshDetails(map);
        });
        map.on("click", (e: { point: { x: number; y: number } }) => {
          if (cancelled) return;
          // Query the actual pixel. A padded box lets a nearby station steal an outside click.
          const hits = map.queryRenderedFeatures([e.point.x, e.point.y], {
            layers: ["points-circle", "station-fill", "wide-fill", "outside-fill"],
          });
          const hit =
            hits.find((h) => h.layer.id === "points-circle") ??
            hits.find((h) => h.layer.id === "station-fill") ??
            hits.find((h) => h.layer.id === "wide-fill") ??
            hits.find((h) => h.layer.id === "outside-fill");
          const props = hit?.properties;
          if (hit && props?.areaId) {
            setDetailHidden(false);
            setSelection({
              areaId: props.areaId,
              pointId: hit.layer.id === "points-circle" ? props.id : null,
            });
            setPanelOpen(false);
            setListKind(props.kind === "outside" ? "outside" : "station");
            setQuery("");
            return;
          }
          setSelection(null);
        });
        for (const layer of ["station-fill", "wide-fill", "outside-fill", "points-circle"]) {
          map.on("mouseenter", layer, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layer, () => {
            map.getCanvas().style.cursor = "";
          });
        }
        observer = new ResizeObserver(() => {
          map.resize();
        });
        observer.observe(container);
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          setMapError(
            "地図の初期化に失敗しました（WebGLが利用できない可能性があります）。駅・市区町村一覧は利用できます。",
          );
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
      observer?.disconnect();
      if (localMap) localMap.remove();
      if (mapRef.current === localMap) mapRef.current = null;
    };
  }, [applyZoomState, refreshDetails, setQuery]);

  const [railError, setRailError] = useState(false);
  const [railAttempt, retryRail] = useState(0);
  useEffect(() => {
    if (!mapReady) return;
    const source = mapRef.current?.getSource<GeoJSONSource>("railways");
    if (!source) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load(target: GeoJSONSource) {
      try {
        const response = await fetch(railUrl, { signal });
        if (!response.ok) throw new Error("鉄道の取得失敗");
        const data = readRailways(await response.json());
        if (!signal.aborted) await target.setData(data);
      } catch {
        if (!signal.aborted) setRailError(true);
      }
    }
    void load(source);
    return () => controller.abort();
  }, [mapReady, railAttempt]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !areas.length) return;
    const source = map.getSource<GeoJSONSource>("areas");
    if (!source) return;
    let active = true;
    void source
      .setData({
        type: "FeatureCollection",
        features: [
          ...areas.flatMap(borderFeatures),
          ...areas.map(
            ({ geometry, properties: { kind, areaId, displayCount, displayMedian } }) => ({
              type: "Feature" as const,
              id: areaId,
              geometry,
              properties: { kind, areaId, displayCount, displayMedian },
            }),
          ),
        ],
      })
      .then(() => {
        if (!active) return;
        setAreasDrawn(true);
        loaderRef.current = createAreaLoader(
          areas,
          source,
          DATA_SUFFIX,
          setDetailState,
          updateSelectionSource,
        );
        refreshDetails(map);
      })
      .catch(() => {
        if (active)
          setMapError("区域を地図に表示できませんでした。駅・市区町村の一覧をご利用ください。");
      });
    updateSelectionSource();
    return () => {
      active = false;
      loaderRef.current?.dispose();
      loaderRef.current = null;
    };
  }, [areas, mapReady, refreshDetails, updateSelectionSource]);

  useEffect(() => {
    if (mapRef.current) refreshDetails(mapRef.current);
  }, [selectedAreaId, refreshDetails]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !points.length) return;
    // Keep addresses, dates and other detail-only fields out of the map worker.
    void map.getSource<GeoJSONSource>("points")?.setData({
      type: "FeatureCollection",
      features: points.map(({ geometry, properties: { kind, areaId, id, price } }) => ({
        type: "Feature",
        geometry,
        properties: { kind, areaId, id, price },
      })),
    });
    updateSelectionSource();
  }, [points, mapReady, updateSelectionSource]);

  useEffect(() => {
    updateSelectionSource();
  }, [selection, updateSelectionSource]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const visible = showPoints(zoom, pointsState, pointsLoaded);
    if (map.getLayer("points-circle"))
      map.setLayoutProperty("points-circle", "visibility", visible ? "visible" : "none");
  }, [zoom, pointsState, pointsLoaded, mapReady]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (panelOpen && e.key === "Tab") {
        const buttons = panelRef.current?.querySelectorAll<HTMLElement>("button, input");
        if (!buttons?.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      if (e.key === "Escape") {
        if (panelOpen) {
          setPanelOpen(false);
          listButtonRef.current?.focus();
          return;
        }
        if (compactLayout()) {
          setDetailHidden(true);
          listButtonRef.current?.focus({ preventScroll: true });
          return;
        }
        setSelection((prev) => (prev?.pointId ? { areaId: prev.areaId, pointId: null } : null));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panelOpen]);

  const flyTo = useCallback((center: [number, number], targetZoom: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ center, zoom: targetZoom, duration: reducedMotionRef.current ? 0 : 900 });
  }, []);

  const fitJapan = useCallback(() => {
    setSelection(null);
    setPanelOpen(false);
    setQuery("");
    setListKind("station");
    const map = mapRef.current;
    if (!map) return;
    window.requestAnimationFrame(() => {
      if (mapRef.current !== map || selectionRef.current) return;
      map.resize();
      map.fitBounds(INITIAL_BOUNDS, { padding: 20, duration: reducedMotionRef.current ? 0 : 700 });
    });
  }, [setQuery]);

  const focusArea = useCallback((areaId: string) => {
    setDetailHidden(false);
    setSelection({ areaId, pointId: null, fitBounds: true });
    setPanelOpen(false);
  }, []);

  // Fit the selected area once the map and the resized detail layout are ready.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selection?.fitBounds || !selectedArea) return;
    map.resize();
    map.fitBounds(selectedArea.bbox, {
      padding: { top: 70, left: 48, right: 48, bottom: 40 },
      maxZoom: 12.5,
      duration: reducedMotionRef.current ? 0 : 800,
    });
  }, [mapReady, selectedArea, selection]);

  const selectPoint = useCallback(
    (pointId: string) => {
      const p = pointsRef.current.find((x) => x.properties.id === pointId);
      if (!p) return;
      setSelection({ areaId: p.properties.areaId, pointId });
      flyTo(
        p.geometry.coordinates as [number, number],
        Math.max(mapRef.current?.getZoom() ?? 11, 12),
      );
    },
    [flyTo],
  );

  useEffect(() => {
    const layout = window.matchMedia("(max-width: 900px)");
    const closeOnDesktop = () => {
      if (!layout.matches) setPanelOpen(false);
    };
    layout.addEventListener("change", closeOnDesktop);
    return () => layout.removeEventListener("change", closeOnDesktop);
  }, []);

  const openPanel = () => {
    if (!compactLayout()) {
      panelRef.current?.querySelector("input")?.focus();
      return;
    }
    setDetailHidden(false);
    setPanelOpen(true);
  };
  const closePanel = () => {
    setPanelOpen(false);
    listButtonRef.current?.focus();
  };

  useEffect(() => {
    if (panelOpen) panelRef.current?.querySelector("input")?.focus();
  }, [panelOpen]);

  useEffect(() => {
    const detail = detailRef.current;
    if (!selection || !detail || detailHidden || panelOpen) return;
    detail.scrollTop = 0;
    detailCloseRef.current?.focus({ preventScroll: true });
  }, [selection, detailHidden, panelOpen]);

  const showPointLayer = showPoints(zoom, pointsState, pointsLoaded);
  const legendTitle = showPointLayer
    ? "公示・基準地の地点価格"
    : "駅圏・広域駅圏・駅圏外の住宅地中央値（一部は土地取引を含む参考値）";

  return (
    <div className="map-shell">
      <div className="map-layout">
        <div className="map-panel">
          <div className="map-canvas-wrap">
            <div
              ref={containerRef}
              className="map-canvas"
              role="application"
              aria-label="地価マップ"
            />
            <div className="map-toolbar">
              <button type="button" className="btn btn-secondary" onClick={fitJapan}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                全国に戻る
              </button>
              <button
                ref={listButtonRef}
                type="button"
                className="btn btn-secondary list-open"
                onClick={openPanel}
                aria-controls="area-panel"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="m15 15 6 6" />
                </svg>
                駅・市区町村
              </button>
            </div>
            <div className="map-overlay-top">
              {areasState === "loading" && (
                <p className="status-pill" role="status">
                  区域データを読み込んでいます…
                </p>
              )}
              {areasState === "ready" && !areasDrawn && !mapError && pointsState !== "loading" && (
                <p className="status-pill" role="status">
                  地図を描画しています…
                </p>
              )}
              {pointsState === "loading" && (
                <p className="status-pill" role="status">
                  地点データを読み込んでいます…
                </p>
              )}
              {detailState === "loading" && pointsState !== "loading" && (
                <p className="status-pill" role="status">
                  区域の境界を読み込んでいます…
                </p>
              )}
              {railError && (
                <div className="status-pill status-pill-error" role="alert">
                  <span>鉄道路線を表示できません。</span>
                  <button
                    className="status-pill-action"
                    type="button"
                    onClick={() => {
                      setRailError(false);
                      retryRail((n) => n + 1);
                    }}
                  >
                    再試行
                  </button>
                </div>
              )}
              {detailState === "error" && (
                <div className="status-pill status-pill-error" role="alert">
                  <span>一部の境界を取得できず、簡略表示しています。</span>
                  <button
                    type="button"
                    className="status-pill-action"
                    onClick={() => loaderRef.current?.retry()}
                  >
                    再試行
                  </button>
                </div>
              )}
              {areasState === "error" && (
                <div className="status-pill status-pill-error" role="alert">
                  <span>{areasError}</span>
                  <button
                    type="button"
                    className="status-pill-action"
                    onClick={() => void loadAreas()}
                  >
                    再試行
                  </button>
                </div>
              )}
              {pointsState === "error" && (
                <div className="status-pill status-pill-error" role="alert">
                  <span>{pointsError}</span>
                  <button
                    type="button"
                    className="status-pill-action"
                    onClick={() => void loadPoints()}
                  >
                    再試行
                  </button>
                </div>
              )}
              {mapError && (
                <p className="status-pill status-pill-warn" role="status">
                  {mapError}
                </p>
              )}
            </div>
          </div>
          {selection && selectedArea && (
            <section
              hidden={detailHidden}
              ref={detailRef}
              className="detail-card"
              aria-label="区域の詳細"
            >
              <div className="detail-card-head">
                <div>
                  {selectedArea.properties.kind !== "outside" ? (
                    <>
                      <p className="detail-area-kicker">
                        対象駅内{selectedArea.properties.rank}位 ・{" "}
                        {selectedArea.properties.passengersPerDay.toLocaleString("ja-JP")}人/日（
                        {selectedArea.properties.passengerYear}年度）
                      </p>
                      <h2 className="detail-area-name">
                        {selectedArea.properties.stationName}駅
                        {selectedArea.properties.kind === "wide" ? "（広域駅圏）" : ""}
                      </h2>
                    </>
                  ) : (
                    <>
                      <h2 className="detail-area-name">{selectedArea.properties.name}</h2>
                    </>
                  )}
                </div>
                <button
                  ref={detailCloseRef}
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setSelection(null)}
                  aria-label="選択を解除"
                >
                  選択解除
                </button>
              </div>
              {selectedPoint && (
                <div className="point-detail">
                  <div className="point-detail-head">
                    <p className="point-detail-label">地点の詳細</p>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() =>
                        setSelection({
                          areaId: selectedArea.properties.areaId,
                          pointId: null,
                        })
                      }
                    >
                      区域の詳細に戻る
                    </button>
                  </div>
                  <p className="point-detail-price">
                    {formatPrice(selectedPoint.properties.price)}
                  </p>
                  <p className="point-detail-address">{selectedPoint.properties.address}</p>
                  <dl className="point-detail-meta">
                    <div>
                      <dt>出典</dt>
                      <dd>{sourceLabel(selectedPoint.properties.source)}</dd>
                    </div>
                    <div>
                      <dt>評価日</dt>
                      <dd>{selectedPoint.properties.valuationDate}</dd>
                    </div>
                  </dl>
                </div>
              )}
              {selectedArea.properties.kind !== "outside" && (selectedWide || selectedInner) && (
                <div className="band-switch" role="group" aria-label="距離帯の切替">
                  <button
                    type="button"
                    className={`btn btn-secondary ${selectedArea.properties.kind === "station" ? "is-active" : ""}`}
                    aria-pressed={selectedArea.properties.kind === "station"}
                    aria-label={`${selectedArea.properties.stationName}駅 15分以内`}
                    onClick={() =>
                      focusArea(
                        selectedArea.properties.kind === "station"
                          ? selectedArea.properties.areaId
                          : selectedInner!.properties.areaId,
                      )
                    }
                  >
                    15分以内
                  </button>
                  <button
                    type="button"
                    className={`btn btn-secondary ${selectedArea.properties.kind === "wide" ? "is-active" : ""}`}
                    aria-pressed={selectedArea.properties.kind === "wide"}
                    aria-label={`${selectedArea.properties.stationName}駅 15分超〜60分`}
                    onClick={() =>
                      focusArea(
                        selectedArea.properties.kind === "wide"
                          ? selectedArea.properties.areaId
                          : selectedWide!.properties.areaId,
                      )
                    }
                  >
                    15分超〜60分
                  </button>
                </div>
              )}
              <dl className="detail-stats">
                <div className="detail-stat">
                  <dt>
                    {selectedArea.properties.tradeCount > 0
                      ? "参考中央値"
                      : selectedArea.properties.kind === "outside"
                        ? "駅圏外の住宅地中央値"
                        : selectedArea.properties.kind === "wide"
                          ? "広域駅圏の住宅地中央値"
                          : "住宅地中央値"}
                  </dt>
                  <dd>
                    {selectedArea.properties.displayMedian === null
                      ? selectedArea.properties.kind === "outside"
                        ? "駅圏外の住宅地データなし"
                        : selectedArea.properties.kind === "wide"
                          ? "広域駅圏の住宅地データなし"
                          : "住宅地データなし"
                      : formatPrice(selectedArea.properties.displayMedian)}
                  </dd>
                </div>
                <div className="detail-stat">
                  <dt>{selectedArea.properties.tradeCount > 0 ? "内訳" : "地点数"}</dt>
                  <dd>
                    {selectedArea.properties.tradeCount > 0
                      ? selectedArea.properties.count === 0
                        ? `公示・基準地なし・取引${selectedArea.properties.tradeCount}件`
                        : `公示${selectedArea.properties.l01Count}地点・基準地${selectedArea.properties.l02Count}地点・取引${selectedArea.properties.tradeCount}件`
                      : pointCountLabel(selectedArea.properties)}
                  </dd>
                </div>
              </dl>
              {selectedArea.properties.tradeCount > 0 && (
                <>
                  <p className="detail-note">
                    {selectedArea.properties.count === 0
                      ? "公示・基準地のみ: なし"
                      : `公示・基準地のみ: ${formatPrice(selectedArea.properties.median!)}`}
                  </p>
                  <p className="detail-note">
                    公的地点が少ないため、{tradePeriodLabel(selectedArea.properties)}
                    の住宅地の土地取引（宅地・土地）を含めた参考値です。
                    {tradeAdjustmentLabel(selectedArea.properties)}
                    。取引の位置は町名の代表点による近似で、取引は点表示されません。
                  </p>
                </>
              )}
              {selectedArea.properties.tradeCount === 0 &&
                selectedArea.properties.count > 0 &&
                selectedArea.properties.count <= 2 && (
                  <p className="detail-note">少数地点の参考値です。</p>
                )}
              {selectedArea.properties.displayCount === 0 && (
                <p className="detail-note">
                  {selectedArea.properties.kind === "outside"
                    ? "この市区町村の駅圏外には、2026年の住宅地データはありません。"
                    : selectedArea.properties.kind === "wide"
                      ? "この駅の広域駅圏（徒歩15分超〜60分相当）には、2026年の住宅地データはありません。"
                      : "この駅の徒歩15分相当圏内に、2026年の住宅地データはありません。"}
                </p>
              )}

              {!selectedPoint && (
                <div className="point-list-wrap">
                  <div className="point-list-head">
                    <p className="point-list-title">公示・基準地</p>
                    <p className="point-list-note">
                      {pointsState === "loading"
                        ? "読み込み中…"
                        : pointsState === "error"
                          ? "地点データを取得できませんでした"
                          : `${selectedPoints.length}件`}
                    </p>
                  </div>
                  {pointsState === "error" && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void loadPoints()}
                    >
                      再試行
                    </button>
                  )}
                  {selectedPoints.length > 0 && (
                    <ul key={selectedArea.properties.areaId} className="point-list">
                      {selectedPoints.map((p) => (
                        <li key={p.properties.id}>
                          <button
                            type="button"
                            className="point-item"
                            onClick={() => selectPoint(p.properties.id)}
                          >
                            <span className="point-item-price">
                              {formatPrice(p.properties.price)}
                            </span>
                            <span className="point-item-address">{p.properties.address}</span>
                            <span className="point-item-meta">
                              {sourceLabel(p.properties.source)}・{p.properties.valuationDate}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}
          <MapLegend title={legendTitle} />
        </div>

        <aside
          ref={panelRef}
          id="area-panel"
          role={panelOpen ? "dialog" : undefined}
          aria-modal={panelOpen || undefined}
          className={`detail-panel ${panelOpen ? "is-open" : ""}`}
          aria-label="駅・市区町村の一覧"
        >
          <div className="detail-header">
            <h2>エリアを探す</h2>
            <div className="detail-header-actions">
              {panelOpen && (
                <button
                  type="button"
                  className="btn btn-ghost panel-close"
                  onClick={closePanel}
                  aria-label="地図に戻る"
                >
                  地図に戻る
                </button>
              )}
            </div>
          </div>

          <div className="area-kind-switch" role="group" aria-label="一覧の種類">
            <button
              type="button"
              className={`btn btn-secondary ${listKind === "station" ? "is-active" : ""}`}
              aria-pressed={listKind === "station"}
              onClick={() => {
                setListKind("station");
                setQuery("");
              }}
            >
              駅
            </button>
            <button
              type="button"
              className={`btn btn-secondary ${listKind === "outside" ? "is-active" : ""}`}
              aria-pressed={listKind === "outside"}
              onClick={() => {
                setListKind("outside");
                setQuery("");
              }}
            >
              市区町村（駅圏外）
            </button>
          </div>
          <div className="area-list-head">
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
            <label className="area-list-label" htmlFor="area-search">
              {listKind === "station" ? "駅名で絞り込み" : "市区町村名で絞り込み"}
            </label>
            <input
              type="search"
              id="area-search"
              className="area-select"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                listKind === "station"
                  ? "駅名で検索（例：新宿）"
                  : "市区町村名で検索（例：札幌市中央区）"
              }
            />
          </div>
          <div className="area-list-count">
            <span role="status">
              {areasState === "loading"
                ? "読み込み中…"
                : areasState === "error"
                  ? "取得失敗"
                  : `${filteredAreas.length.toLocaleString("ja-JP")}件`}
            </span>
            <span>{listKind === "station" ? "乗降客数順" : "市区町村コード順"}</span>
          </div>
          <div className="area-results">
            {areasState === "loading" && <div className="loading-rows" aria-hidden="true" />}
            {areasState === "error" && (
              <p className="detail-note">
                一覧を読み込めませんでした。{" "}
                <button
                  type="button"
                  className="status-pill-action"
                  onClick={() => void loadAreas()}
                >
                  再試行
                </button>
              </p>
            )}
            {areasState === "ready" && filteredAreas.length === 0 && (
              <p className="detail-note">
                {listKind === "station"
                  ? "該当する駅がありません。"
                  : "該当する市区町村がありません。"}
              </p>
            )}
            <ul className="area-list">
              {filteredAreas.slice(0, limit).map((a) => {
                const wide =
                  a.properties.kind === "station"
                    ? wideByStation.get(a.properties.stationId)
                    : undefined;
                const bandButton = (area: AreaFeature) => {
                  const p = area.properties;
                  const active = selection?.areaId === p.areaId;
                  const distance = p.kind === "wide" ? "15分超〜60分" : "15分以内";
                  const name = p.kind === "outside" ? p.name : `${p.stationName}駅 ${distance}`;
                  return (
                    <button
                      type="button"
                      className={`area-band-btn ${active ? "is-active" : ""}`}
                      aria-pressed={active}
                      aria-label={name}
                      aria-describedby={`price-${p.areaId}`}
                      onClick={() => focusArea(p.areaId)}
                    >
                      <span className="area-item-name">
                        {p.kind === "station" && <span className="area-rank">{p.rank}</span>}
                        {p.kind === "outside"
                          ? p.name
                          : p.kind === "station"
                            ? p.stationName
                            : null}
                      </span>
                      {p.kind !== "outside" && <span className="area-band-label">{distance}</span>}
                      <span className="area-value" id={`price-${p.areaId}`}>
                        <span className="area-item-price">
                          <span
                            aria-hidden="true"
                            className="price-dot"
                            style={{
                              backgroundColor:
                                bandForPrice(p.displayMedian)?.color ?? NO_DATA_COLOR,
                            }}
                          />
                          {formatPrice(p.displayMedian)}
                        </span>
                        <span className="area-item-count">
                          {p.tradeCount > 0 ? `参考・${p.displayCount}件` : `${p.displayCount}件`}
                        </span>
                      </span>
                    </button>
                  );
                };
                return (
                  <li key={a.properties.areaId} className="area-item">
                    {bandButton(a)}
                    {wide && bandButton(wide)}
                  </li>
                );
              })}
            </ul>
            {limit < filteredAreas.length && (
              <button
                type="button"
                ref={moreRef}
                className="btn btn-ghost"
                onClick={() => setLimit((n) => n + PAGE_SIZE)}
              >
                さらに表示
              </button>
            )}
          </div>
        </aside>
      </div>
      {panelOpen && (
        <button
          type="button"
          className="panel-backdrop"
          aria-label="一覧を閉じる"
          onClick={closePanel}
        />
      )}
    </div>
  );
}
