"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Feature, FeatureCollection, Point, Polygon } from "geojson";
import { formatPrice } from "@/lib/land-price/bands";
import { MapLegend } from "./map-legend";
import { buildMapStyle, INITIAL_BOUNDS } from "./map-layers";

let workerUrlSet = false;

export type StationAreaProperties = {
  stationId: string;
  stationName: string;
  rank: number;
  passengersPerDay: number;
  passengerYear: number;
  centerLon: number;
  centerLat: number;
  median: number | null;
  count: number;
  l01Count: number;
  l02Count: number;
};

export type StationPointProperties = {
  id: string;
  code: string;
  address: string;
  price: number;
  source: "L01" | "L02";
  valuationDate: string;
  stationId: string;
  stationName: string;
};

type AreaFeature = Feature<Polygon, StationAreaProperties>;
type PointFeature = Feature<Point, StationPointProperties>;
type AreasCollection = FeatureCollection<Polygon, StationAreaProperties> & {
  schemaVersion?: number;
};
type PointsCollection = FeatureCollection<Point, StationPointProperties> & {
  schemaVersion?: number;
};
type Selection = { stationId: string; pointId: string | null } | null;
type LoadState = "idle" | "loading" | "ready" | "error";

type MaplibreModule = typeof import("maplibre-gl");
type MapInstance = import("maplibre-gl").Map;

const EMPTY_POINTS: PointsCollection = { type: "FeatureCollection", features: [] };
const SCHEMA_VERSION = 3;
const DATA_URL = `/data/2026/areas.geojson?v=${SCHEMA_VERSION}`;
const POINTS_URL = `/data/2026/points.geojson?v=${SCHEMA_VERSION}`;

function isAreasCollection(value: unknown): value is AreasCollection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { type?: unknown; features?: unknown; schemaVersion?: unknown };
  return (
    v.type === "FeatureCollection" &&
    Array.isArray(v.features) &&
    v.schemaVersion === SCHEMA_VERSION
  );
}
function isPointsCollection(value: unknown): value is PointsCollection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { type?: unknown; features?: unknown; schemaVersion?: unknown };
  return (
    v.type === "FeatureCollection" &&
    Array.isArray(v.features) &&
    v.schemaVersion === SCHEMA_VERSION
  );
}

function pointCountLabel(p: StationAreaProperties): string {
  return `${p.count}件（公示${p.l01Count}・基準地${p.l02Count}）`;
}
function sourceLabel(source: "L01" | "L02"): string {
  return source === "L01" ? "地価公示" : "都道府県地価調査";
}
function formatYen(price: number): string {
  return `${new Intl.NumberFormat("ja-JP").format(price)} 円/㎡`;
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const maplibreRef = useRef<MaplibreModule | null>(null);
  const areasRef = useRef<AreaFeature[]>([]);
  const pointsRef = useRef<PointFeature[]>([]);
  const pointsLoadedRef = useRef(false);
  const pointsLoadingRef = useRef(false);
  const selectionRef = useRef<Selection>(null);
  const reducedMotionRef = useRef(false);
  const actionRef = useRef(0);

  const [areas, setAreas] = useState<AreaFeature[]>([]);
  const [points, setPoints] = useState<PointFeature[]>([]);
  const [pointsLoaded, setPointsLoaded] = useState(false);
  const [areasState, setAreasState] = useState<LoadState>("loading");
  const [areasError, setAreasError] = useState<string | null>(null);
  const [pointsState, setPointsState] = useState<LoadState>("idle");
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(5);
  const [selection, setSelection] = useState<Selection>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [query, setQuery] = useState("");

  const listButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const detailCloseRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const prevSelectionRef = useRef<Selection>(null);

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
    return areas.find((a) => a.properties.stationId === selection.stationId) ?? null;
  }, [selection, areas]);

  const selectedPoint = useMemo(() => {
    if (!selection?.pointId) return null;
    return points.find((p) => p.properties.id === selection.pointId) ?? null;
  }, [selection, points]);

  const selectedPoints = useMemo(() => {
    if (!selectedArea) return [];
    return points
      .filter((p) => p.properties.stationId === selectedArea.properties.stationId)
      .sort(
        (a, b) =>
          b.properties.price - a.properties.price ||
          a.properties.id.localeCompare(b.properties.id, "en"),
      );
  }, [points, selectedArea]);

  const filteredAreas = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("ja");
    const list = q
      ? areas.filter((a) => a.properties.stationName.toLocaleLowerCase("ja").includes(q))
      : areas;
    return [...list].sort(
      (a, b) =>
        a.properties.rank - b.properties.rank ||
        a.properties.stationId.localeCompare(b.properties.stationId, "en"),
    );
  }, [areas, query]);

  const updateSelectionSource = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("selection") as { setData?: (d: unknown) => void } | undefined;
    if (!src?.setData) return;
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
    const a = areasRef.current.find((x) => x.properties.stationId === sel.stationId);
    src.setData(a ? { type: "FeatureCollection", features: [a] } : EMPTY_POINTS);
  }, []);

  const applyZoomState = useCallback((map: MapInstance) => {
    setZoom(map.getZoom());
  }, []);

  const loadAreas = useCallback(async (signal?: AbortSignal) => {
    setAreasState("loading");
    setAreasError(null);
    try {
      const res = await fetch(DATA_URL, { signal });
      if (!res.ok) throw new Error(`駅圏データの取得に失敗しました (${res.status})`);
      const json: unknown = await res.json();
      if (!isAreasCollection(json)) throw new Error("駅圏データの形式が不正です");
      const features = (json.features as AreaFeature[]).filter(
        (f) => f?.type === "Feature" && f.properties?.stationId,
      );
      if (!signal?.aborted) {
        setAreas(features);
        setAreasState("ready");
      }
      return features;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return null;
      if (!signal?.aborted) {
        setAreasState("error");
        setAreasError("駅圏データの読み込みに失敗しました。");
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
      if (!isPointsCollection(json)) throw new Error("地点データの形式が不正です");
      const features = (json.features as PointFeature[]).filter(
        (f) => f?.type === "Feature" && typeof f.properties?.id === "string",
      );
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

  useEffect(() => {
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      void loadAreas(ac.signal);
    }, 0);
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
        maplibreRef.current = ml;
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
        map.on("load", () => {
          if (cancelled) return;
          setMapReady(true);
          applyZoomState(map);
          if (areasRef.current.length > 0) {
            (map.getSource("areas") as { setData?: (d: unknown) => void } | undefined)?.setData?.({
              type: "FeatureCollection",
              features: areasRef.current,
            });
          }
          if (pointsRef.current.length > 0) {
            (map.getSource("points") as { setData?: (d: unknown) => void } | undefined)?.setData?.({
              type: "FeatureCollection",
              features: pointsRef.current,
            });
          }
          updateSelectionSource();
          if (map.getZoom() >= 9) void loadPoints();
        });
        map.on("moveend", () => {
          if (cancelled) return;
          applyZoomState(map);
          if (map.getZoom() >= 9) void loadPoints();
        });
        map.on("click", "areas-fill", (e: { features?: Array<{ properties?: unknown }> }) => {
          if (cancelled) return;
          const stationId = (e.features?.[0]?.properties as { stationId?: string } | undefined)
            ?.stationId;
          if (stationId) setSelection({ stationId, pointId: null });
        });
        map.on("click", "areas-outline", (e: { features?: Array<{ properties?: unknown }> }) => {
          if (cancelled) return;
          const stationId = (e.features?.[0]?.properties as { stationId?: string } | undefined)
            ?.stationId;
          if (stationId) setSelection({ stationId, pointId: null });
        });
        map.on("click", "points-circle", (e: { features?: Array<{ properties?: unknown }> }) => {
          if (cancelled) return;
          const props = e.features?.[0]?.properties as
            | { id?: string; stationId?: string }
            | undefined;
          if (props?.id && props.stationId)
            setSelection({ stationId: props.stationId, pointId: props.id });
        });
        map.on("click", (e: { point: { x: number; y: number } }) => {
          if (cancelled) return;
          const layers = ["points-circle", "areas-fill", "areas-outline"].filter((l) =>
            map.getLayer(l),
          );
          const hits = map.queryRenderedFeatures(
            [
              [e.point.x - 4, e.point.y - 4],
              [e.point.x + 4, e.point.y + 4],
            ],
            { layers },
          );
          if (hits.length === 0) setSelection(null);
        });
        for (const layer of ["areas-fill", "areas-outline", "points-circle"]) {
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
            "地図の初期化に失敗しました（WebGLが利用できない可能性があります）。駅一覧は利用できます。",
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
  }, [applyZoomState, loadPoints, updateSelectionSource]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource("areas") as { setData?: (d: unknown) => void } | undefined)?.setData?.({
      type: "FeatureCollection",
      features: areas,
    });
    updateSelectionSource();
  }, [areas, mapReady, updateSelectionSource]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource("points") as { setData?: (d: unknown) => void } | undefined)?.setData?.({
      type: "FeatureCollection",
      features: points,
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
      if (e.key === "Escape") {
        if (panelOpen) {
          setPanelOpen(false);
          listButtonRef.current?.focus();
        }
        setSelection((prev) =>
          prev?.pointId ? { stationId: prev.stationId, pointId: null } : null,
        );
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
    actionRef.current++;
    setSelection(null);
    setPanelOpen(false);
    setQuery("");
    const map = mapRef.current;
    if (!map) return;
    map.fitBounds(INITIAL_BOUNDS, { padding: 20, duration: reducedMotionRef.current ? 0 : 700 });
  }, []);

  const focusStation = useCallback(
    async (stationId: string) => {
      actionRef.current++;
      const action = actionRef.current;
      setSelection({ stationId, pointId: null });
      setPanelOpen(false);
      const area = areasRef.current.find((a) => a.properties.stationId === stationId);
      if (!pointsLoadedRef.current) void loadPoints();
      if (!area) return;
      const map = mapRef.current;
      if (!map) return;
      try {
        const ml = maplibreRef.current;
        if (!ml) return;
        const bounds = new ml.LngLatBounds();
        for (const ring of area.geometry.coordinates)
          for (const coord of ring) bounds.extend(coord as [number, number]);
        if (!bounds.isEmpty())
          map.fitBounds(bounds, {
            padding: 70,
            maxZoom: 12.5,
            duration: reducedMotionRef.current ? 0 : 800,
          });
      } catch {
        /* ignore */
      }
      if (action !== actionRef.current) return;
    },
    [loadPoints],
  );

  const selectPoint = useCallback(
    (pointId: string) => {
      const p = pointsRef.current.find((x) => x.properties.id === pointId);
      if (!p) return;
      setSelection({ stationId: p.properties.stationId, pointId });
      flyTo(
        p.geometry.coordinates as [number, number],
        Math.max(mapRef.current?.getZoom() ?? 11, 12),
      );
    },
    [flyTo],
  );

  const openPanel = () => {
    lastFocusRef.current = (document.activeElement as HTMLElement) ?? null;
    setPanelOpen(true);
  };
  const closePanel = () => {
    setPanelOpen(false);
    (lastFocusRef.current ?? listButtonRef.current)?.focus();
  };

  useEffect(() => {
    if (panelOpen) panelRef.current?.querySelector<HTMLElement>("button, input, [href]")?.focus();
  }, [panelOpen]);

  useEffect(() => {
    const prev = prevSelectionRef.current;
    prevSelectionRef.current = selection;
    if (!selection) return;
    const changed =
      !prev || prev.stationId !== selection.stationId || prev.pointId !== selection.pointId;
    if (!changed) return;
    const t = window.setTimeout(() => detailCloseRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [selection]);

  const showPointLayer = showPoints(zoom, pointsState, pointsLoaded);
  const legendTitle = showPointLayer ? "公示地点の価格" : "駅圏の住宅地中央値";

  return (
    <div className="map-shell">
      <div className="map-toolbar">
        <div className="map-toolbar-left">
          <button type="button" className="btn btn-secondary" onClick={fitJapan}>
            全国に戻る
          </button>
          <button
            ref={listButtonRef}
            type="button"
            className="btn btn-secondary list-open"
            onClick={openPanel}
            aria-expanded={panelOpen}
            aria-controls="station-panel"
          >
            駅一覧
          </button>
          <p className="map-toolbar-note">
            JR乗降客数上位500駅の徒歩15分相当（直線1.2km）を表示します。地図の駅圏や地点を選ぶと詳細を確認できます。
          </p>
        </div>
      </div>

      <div className="map-layout">
        <div className="map-panel">
          <div className="map-canvas-wrap">
            <div
              ref={containerRef}
              className="map-canvas"
              role="application"
              aria-label="地価マップ"
            />
            <div className="map-overlay-top">
              {areasState === "loading" && (
                <p className="status-pill">駅圏データを読み込んでいます…</p>
              )}
              {pointsState === "loading" && (
                <p className="status-pill">地点データを読み込んでいます…</p>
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
            <MapLegend title={legendTitle} hasSelection={selection !== null} />
          </div>
        </div>

        <aside
          ref={panelRef}
          id="station-panel"
          className={`detail-panel ${panelOpen ? "is-open" : ""}`}
          aria-label="駅の詳細"
        >
          <div className="detail-header">
            <p className="detail-eyebrow">駅</p>
            <div className="detail-header-actions">
              {panelOpen && (
                <button type="button" className="btn btn-ghost panel-close" onClick={closePanel}>
                  閉じる
                </button>
              )}
            </div>
          </div>

          <div className="detail-body">
            {selection && selectedArea ? (
              <div className="detail-card">
                <div className="detail-card-head">
                  <div>
                    <p className="detail-area-kicker">
                      {selectedArea.properties.rank}位 ・{" "}
                      {selectedArea.properties.passengersPerDay.toLocaleString("ja-JP")}人/日（
                      {selectedArea.properties.passengerYear}年度）
                    </p>
                    <h2 className="detail-area-name">{selectedArea.properties.stationName}駅</h2>
                  </div>
                  <button
                    ref={detailCloseRef}
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setSelection(null)}
                    aria-label="選択を解除"
                  >
                    閉じる
                  </button>
                </div>
                <dl className="detail-stats">
                  <div className="detail-stat">
                    <dt>住宅地中央値</dt>
                    <dd>
                      {selectedArea.properties.median === null
                        ? "住宅地データなし"
                        : formatYen(selectedArea.properties.median)}
                    </dd>
                  </div>
                  <div className="detail-stat">
                    <dt>地点数</dt>
                    <dd>{pointCountLabel(selectedArea.properties)}</dd>
                  </div>
                </dl>
                {selectedArea.properties.count > 0 && selectedArea.properties.count <= 2 && (
                  <p className="detail-note">少数地点の参考値です。</p>
                )}
                {selectedArea.properties.count === 0 && (
                  <p className="detail-note">
                    この駅の徒歩15分相当圏内に、2026年の住宅地データはありません。
                  </p>
                )}

                {selectedPoint ? (
                  <div className="point-detail">
                    <div className="point-detail-head">
                      <p className="point-detail-label">地点の詳細</p>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() =>
                          setSelection({
                            stationId: selectedArea.properties.stationId,
                            pointId: null,
                          })
                        }
                      >
                        駅の詳細に戻る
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
                ) : (
                  <div className="point-list-wrap">
                    <div className="point-list-head">
                      <p className="point-list-title">地点</p>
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
                    {pointsLoaded &&
                      selectedPoints.length === 0 &&
                      selectedArea.properties.count > 0 && (
                        <p className="detail-note">
                          この駅の地点を表示するには、地図を拡大してください。
                        </p>
                      )}
                    {selectedPoints.length > 0 && (
                      <ul className="point-list">
                        {selectedPoints.slice(0, 80).map((p) => (
                          <li key={p.properties.id}>
                            <button
                              type="button"
                              className="point-item"
                              onClick={() => selectPoint(p.properties.id)}
                            >
                              <span className="point-item-price">
                                {formatYen(p.properties.price)}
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
              </div>
            ) : (
              <div className="detail-empty">
                <p className="detail-empty-title">駅を選ぶと詳細が表示されます</p>
                <p className="detail-empty-text">
                  地図上の駅圏、または下の駅一覧から選んでください。
                </p>
              </div>
            )}

            <div className="area-list-wrap">
              <div className="area-list-head">
                <label className="area-list-label" htmlFor="station-search">
                  駅名で絞り込み
                </label>
                <input
                  id="station-search"
                  className="area-select"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="例: 新宿"
                />
              </div>
              <p className="area-list-count">{filteredAreas.length}件</p>
              {areasState === "error" && (
                <p className="detail-note">駅一覧を読み込めませんでした。</p>
              )}
              {areasState === "ready" && filteredAreas.length === 0 && (
                <p className="detail-note">該当する駅がありません。</p>
              )}
              <ul className="area-list">
                {filteredAreas.map((a) => {
                  const active = selection?.stationId === a.properties.stationId;
                  return (
                    <li key={a.properties.stationId}>
                      <button
                        type="button"
                        className={`area-item ${active ? "is-active" : ""}`}
                        aria-pressed={active}
                        onClick={() => void focusStation(a.properties.stationId)}
                      >
                        <span className="area-item-name">
                          <span className="area-rank">{a.properties.rank}</span>
                          {a.properties.stationName}
                        </span>
                        <span className="area-item-meta">
                          <span className="area-item-price">
                            {a.properties.median === null
                              ? "データなし"
                              : formatYen(a.properties.median)}
                          </span>
                          <span className="area-item-count">{a.properties.count}件</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </aside>
      </div>
      {panelOpen && (
        <button
          type="button"
          className="panel-backdrop"
          aria-label="駅一覧を閉じる"
          onClick={closePanel}
        />
      )}
    </div>
  );
}
