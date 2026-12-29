"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preload } from "react-dom";
import type { GeoJSONSource } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { AreaDetail } from "./area-detail";
import { AreaList, PAGE_SIZE, type ListKind } from "./area-list";
import { useMapData, DATA_URL, AREA_SUFFIX, type LoadState } from "./use-map-data";
import { useLandMap, type Selection } from "./use-land-map";
import { displayFeatures } from "@/lib/land-price/area-details";
import { INITIAL_BOUNDS } from "./map-layers";
import { borderFeatures, zonePrefectureFeature } from "@/lib/land-price/borders";
import { createAreaLoader, type DetailState } from "./area-loader";
import { MapLegend } from "./map-legend";
import { RAIL_VERSION, readRailways } from "@/lib/land-price/railway-format";
const railUrl =
  "/data/2026/railway-overview.geojson" +
  (process.env.NODE_ENV === "production" ? ".br" : "") +
  "?v=rail-" +
  RAIL_VERSION;
type MapInstance = import("maplibre-gl").Map;

const EMPTY_POINTS: FeatureCollection = { type: "FeatureCollection", features: [] };

function compactLayout() {
  return window.matchMedia("(max-width: 900px)").matches;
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
  const selectionRef = useRef<Selection>(null);
  const reducedMotionRef = useRef(false);

  const [detailState, setDetailState] = useState<DetailState>("idle");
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
    selectionRef.current = selection;
  }, [selection]);

  const selectedAreaId = selection?.areaId;
  const {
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
  } = useMapData(zoom, selectedAreaId);
  const selectedPoint = selection?.pointId
    ? (pointIndex.byId.get(selection.pointId) ?? null)
    : null;
  const selectedPoints = selectedAreaId
    ? (pointIndex.byArea.get(selectedArea?.mergedInto ?? selectedAreaId) ?? [])
    : [];
  const filteredAreas = useMemo(
    () => areaIndex.search(listKind, query),
    [areaIndex, listKind, query],
  );
  const wideByStation = areaIndex.wide;
  const selectedWide =
    selectedArea && selectedArea.properties.kind !== "outside"
      ? (wideByStation.get(selectedArea.properties.stationId) ?? null)
      : null;
  const selectedInner =
    selectedArea?.properties.kind === "wide"
      ? (areaIndex.inner.get(selectedArea.properties.stationId) ?? null)
      : null;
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
      const p = indexRef.current.pointIndex.byId.get(sel.pointId);
      src.setData(p ? { type: "FeatureCollection", features: [p] } : EMPTY_POINTS);
      return;
    }
    const a = indexRef.current.areaIndex.byId.get(sel.areaId);

    src.setData(
      a
        ? {
            type: "FeatureCollection",
            features: indexRef.current.areaIndex
              .group(a)
              .flatMap((member) =>
                displayFeatures(
                  member,
                  loaderRef.current?.geometries.get(member.properties.areaId),
                ),
              ),
          }
        : EMPTY_POINTS,
    );
  }, [mapReady, indexRef]);

  const refreshDetails = useCallback((map: MapInstance) => {
    const loader = loaderRef.current;
    if (!loader) return;
    const b = map.getBounds();
    loader.refresh(
      map.getZoom() >= 14 ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null,
      selectionRef.current?.areaId,
    );
  }, []);

  const applyZoomState = useCallback((map: MapInstance) => {
    setZoom(map.getZoom());
  }, []);

  useLandMap({
    mapRef,
    containerRef,
    applyZoomState,
    refreshDetails,
    setMapReady,
    setMapError,
    setSelection,
    setDetailHidden,
    setPanelOpen,
    setListKind,
    setQuery,
  });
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
          ...areas.flatMap((a) => {
            const zone = zonePrefectureFeature(a);
            return zone ? [zone] : [];
          }),
          ...areas.flatMap((a) => displayFeatures(a)),
        ],
      })
      .then(() => {
        if (!active) return;
        setAreasDrawn(true);
        loaderRef.current = createAreaLoader(
          areas,
          source,
          AREA_SUFFIX,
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
    const boxes = areaIndex.group(selectedArea).map((a) => a.bbox);
    map.fitBounds(
      [
        Math.min(...boxes.map((b) => b[0])),
        Math.min(...boxes.map((b) => b[1])),
        Math.max(...boxes.map((b) => b[2])),
        Math.max(...boxes.map((b) => b[3])),
      ],
      {
        padding: { top: 70, left: 48, right: 48, bottom: 40 },
        maxZoom: 12.5,
        duration: reducedMotionRef.current ? 0 : 800,
      },
    );
  }, [mapReady, selectedArea, selection, areaIndex]);

  const selectPoint = useCallback(
    (pointId: string) => {
      const p = indexRef.current.pointIndex.byId.get(pointId);
      if (!p) return;
      setSelection({ areaId: selectedAreaId ?? p.properties.areaId, pointId });
      flyTo(
        p.geometry.coordinates as [number, number],
        Math.max(mapRef.current?.getZoom() ?? 11, 12),
      );
    },
    [flyTo, indexRef, selectedAreaId],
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
            <AreaDetail
              detailHidden={detailHidden}
              detailRef={detailRef}
              detailCloseRef={detailCloseRef}
              selectedArea={selectedArea}
              selectedPoint={selectedPoint}
              selectedInner={selectedInner}
              selectedWide={selectedWide}
              selectedPoints={selectedPoints}
              pointsState={pointsState}
              setSelection={setSelection}
              focusArea={focusArea}
              selectPoint={selectPoint}
              loadPoints={loadPoints}
            />
          )}
          <MapLegend title={legendTitle} />
        </div>

        <AreaList
          panelRef={panelRef}
          panelOpen={panelOpen}
          closePanel={closePanel}
          listKind={listKind}
          setListKind={setListKind}
          query={query}
          setQuery={setQuery}
          areasState={areasState}
          filteredAreas={filteredAreas}
          loadAreas={loadAreas}
          limit={limit}
          wideByStation={wideByStation}
          selectedAreaId={selectedAreaId}
          focusArea={focusArea}
          moreRef={moreRef}
          setLimit={setLimit}
        />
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
