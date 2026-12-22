"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Feature,
  FeatureCollection,
  Point,
  Polygon,
  MultiPolygon,
  MultiLineString,
} from "geojson";
import { formatPrice } from "@/lib/land-price/bands";
import { MapLegend } from "./map-legend";
import { buildMapStyle, INITIAL_BOUNDS } from "./map-layers";
import type { AreaProperties, PointProperties } from "@/lib/land-price/data";

let workerUrlSet = false;

type AreaFeature = Feature<Polygon | MultiPolygon, AreaProperties>;
type PointFeature = Feature<Point, PointProperties>;
type AreasCollection = FeatureCollection<Polygon | MultiPolygon, AreaProperties>;
type OutlineFeature = Feature<MultiLineString, { code: string; name: string }>;
type OutlinesCollection = FeatureCollection<MultiLineString, { code: string; name: string }>;
type PointsCollection = FeatureCollection<Point, PointProperties>;
type Selection =
  | { kind: "area"; code: string; zone: "all" | "inside" | "outside"; stationId: string | null }
  | { kind: "point"; id: string }
  | null;

type LoadState = "loading" | "ready" | "error";

function showPoints(zoom: number, state: LoadState, loaded: boolean): boolean {
  return zoom >= 10 && state === "ready" && loaded;
}

type MaplibreModule = typeof import("maplibre-gl");
type MapInstance = import("maplibre-gl").Map;

const EMPTY_POINTS: PointsCollection = { type: "FeatureCollection", features: [] };

function isAreasCollection(value: unknown): value is AreasCollection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { type?: unknown; features?: unknown };
  return v.type === "FeatureCollection" && Array.isArray(v.features);
}
function isPointsCollection(value: unknown): value is PointsCollection {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { type?: unknown; features?: unknown };
  return v.type === "FeatureCollection" && Array.isArray(v.features);
}

function prefName(name: string): string {
  const m = name.match(/^(北海道|東京都|(?:京都|大阪)府|.+?県)/);
  return m ? m[1] : "その他";
}
function cityName(name: string, pref: string): string {
  return name.startsWith(pref) ? name.slice(pref.length) || name : name;
}

function pointFeatureForSelection(
  selection: Selection,
  points: PointFeature[],
  areas: AreaFeature[],
  outlines: OutlineFeature[],
): FeatureCollection {
  if (!selection) return EMPTY_POINTS;
  if (selection.kind === "point") {
    const f = points.find((p) => p.properties.id === selection.id);
    return f ? { type: "FeatureCollection", features: [f] } : EMPTY_POINTS;
  }
  if (selection.zone === "all") {
    const outline = outlines.find((candidate) => candidate.properties.code === selection.code);
    return outline ? { type: "FeatureCollection", features: [outline] } : EMPTY_POINTS;
  }
  const a = areas.find(
    (p) =>
      p.properties.code === selection.code &&
      (selection.zone === "all" ||
        (p.properties.zone === selection.zone && p.properties.stationId === selection.stationId)),
  );
  return a ? { type: "FeatureCollection", features: [a] } : EMPTY_POINTS;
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
  const outlinesRef = useRef<OutlineFeature[]>([]);
  const pointsRef = useRef<PointFeature[]>([]);
  const pointsLoadedRef = useRef(false);
  const pointsLoadingRef = useRef(false);
  const pointsRequestRef = useRef<Promise<PointFeature[] | null> | null>(null);
  const actionRef = useRef(0);
  const selectionRef = useRef<Selection>(null);
  const reducedMotionRef = useRef(false);

  const [areas, setAreas] = useState<AreaFeature[]>([]);
  const [outlines, setOutlines] = useState<OutlineFeature[]>([]);
  const [points, setPoints] = useState<PointFeature[]>([]);
  const [pointsLoaded, setPointsLoaded] = useState(false);
  const [areasState, setAreasState] = useState<LoadState>("loading");
  const [areasError, setAreasError] = useState<string | null>(null);
  const [pointsState, setPointsState] = useState<LoadState>("ready");
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(5);
  const [selection, setSelection] = useState<Selection>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [prefFilter, setPrefFilter] = useState("");
  const [noPointsInView, setNoPointsInView] = useState(false);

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

  const selectedArea = useMemo<AreaFeature | null>(() => {
    if (!selection || selection.kind !== "area") return null;
    const match = areas.find(
      (a) =>
        a.properties.code === selection.code &&
        (selection.zone === "all" ||
          (a.properties.zone === selection.zone && a.properties.stationId === selection.stationId)),
    );
    if (!match || selection.zone !== "all") return match ?? null;
    return {
      ...match,
      properties: {
        ...match.properties,
        median: match.properties.totalMedian ?? null,
        count: match.properties.totalCount ?? 0,
      },
    };
  }, [selection, areas]);

  const selectedPoint = useMemo(() => {
    if (!selection || selection.kind !== "point") return null;
    return points.find((p) => p.properties.id === selection.id) ?? null;
  }, [selection, points]);

  const selectedAreaPoints = useMemo(() => {
    if (!selectedArea) return [];
    return points
      .filter(
        (p) =>
          p.properties.code === selectedArea.properties.code &&
          ((selection?.kind === "area" && selection.zone === "all") ||
            (p.properties.zone === selectedArea.properties.zone &&
              p.properties.stationId === selectedArea.properties.stationId)),
      )
      .sort(
        (a, b) =>
          b.properties.price - a.properties.price || a.properties.id.localeCompare(b.properties.id),
      );
  }, [points, selectedArea, selection]);

  const selectedAreaZones = useMemo(
    () =>
      selectedArea ? areas.filter((a) => a.properties.code === selectedArea.properties.code) : [],
    [areas, selectedArea],
  );

  const prefOptions = useMemo(() => {
    const prefCodeByName = new Map<string, string>();
    for (const a of areas) {
      const name = prefName(a.properties.name);
      if (!prefCodeByName.has(name)) {
        prefCodeByName.set(name, a.properties.code.slice(0, 2));
      }
    }
    return [...prefCodeByName.keys()].sort((a, b) => {
      const ac = prefCodeByName.get(a) ?? "99";
      const bc = prefCodeByName.get(b) ?? "99";
      return ac.localeCompare(bc) || a.localeCompare(b, "ja");
    });
  }, [areas]);

  const effectivePrefFilter = prefFilter || prefOptions[0] || "";

  const filteredAreas = useMemo(() => {
    const list = effectivePrefFilter
      ? areas.filter((a) => prefName(a.properties.name) === effectivePrefFilter)
      : areas;
    return [
      ...new Map(
        list.map((a) => [
          a.properties.code,
          {
            ...a,
            properties: {
              ...a.properties,
              median: a.properties.totalMedian ?? null,
              count: a.properties.totalCount ?? 0,
              zone: "inside" as const,
              stationId: null,
              stationName: null,
            },
          },
        ]),
      ).values(),
    ].sort(
      (a, b) =>
        a.properties.name.localeCompare(b.properties.name, "ja") ||
        a.properties.code.localeCompare(b.properties.code),
    );
  }, [areas, effectivePrefFilter]);

  const updateSelectionSource = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("selection") as { setData?: (d: unknown) => void } | undefined;
    if (!src?.setData) return;
    src.setData(
      pointFeatureForSelection(
        selectionRef.current,
        pointsRef.current,
        areasRef.current,
        outlinesRef.current,
      ),
    );
  }, []);

  const applyZoomState = useCallback((map: MapInstance) => {
    const z = map.getZoom();
    setZoom(z);
    if (
      z >= 10 &&
      pointsLoadedRef.current &&
      !pointsLoadingRef.current &&
      map.getLayer("points-circle") &&
      map.getSource("points")
    ) {
      const b = map.getBounds();
      const west = b.getWest();
      const east = b.getEast();
      const south = b.getSouth();
      const north = b.getNorth();
      const hasInView = pointsRef.current.some((f) => {
        const c = f.geometry?.coordinates;
        if (!c || c.length < 2) return false;
        const [lng, lat] = c;
        return lng >= west && lng <= east && lat >= south && lat <= north;
      });
      setNoPointsInView(!hasInView);
    } else {
      setNoPointsInView(false);
    }
  }, []);

  const loadAreas = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/data/2026/areas.geojson", { signal });
      if (!res.ok) throw new Error(`行政区域データの取得に失敗しました (${res.status})`);
      const json: unknown = await res.json();
      if (!isAreasCollection(json)) throw new Error("行政区域データの形式が不正です");
      const outlineData = (json as AreasCollection & { municipalOutlines?: OutlinesCollection })
        .municipalOutlines;
      if (
        !outlineData ||
        outlineData.type !== "FeatureCollection" ||
        !Array.isArray(outlineData.features)
      )
        throw new Error("行政区域境界データの形式が不正です");
      const validOutlines = outlineData.features as OutlineFeature[];
      const features = (json.features as AreaFeature[]).filter(
        (f) => f && f.type === "Feature" && f.properties && typeof f.properties.code === "string",
      );
      if (!signal?.aborted) {
        setAreas(features);
        outlinesRef.current = validOutlines;
        setOutlines(validOutlines);
        setAreasState("ready");
        setAreasError(null);
      }
      return features;
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return null;
      if (!signal?.aborted) {
        setAreasState("error");
        setAreasError("行政区域データの読み込みに失敗しました。");
      }
      return null;
    }
  }, []);

  const retryAreas = useCallback(() => {
    setAreasState("loading");
    setAreasError(null);
    void loadAreas();
  }, [loadAreas]);

  const loadPoints = useCallback(async (signal?: AbortSignal) => {
    if (pointsLoadedRef.current) return pointsRef.current;
    if (pointsRequestRef.current) return pointsRequestRef.current;
    const request = (async () => {
      pointsLoadingRef.current = true;
      setPointsState("loading");
      setPointsError(null);
      try {
        const res = await fetch("/data/2026/points.geojson", { signal });
        if (!res.ok) throw new Error(`公示地点データの取得に失敗しました (${res.status})`);
        const json: unknown = await res.json();
        if (!isPointsCollection(json)) throw new Error("公示地点データの形式が不正です");
        const features = (json.features as PointFeature[]).filter(
          (f) => f && f.type === "Feature" && f.properties && typeof f.properties.id === "string",
        );
        if (!signal?.aborted) {
          pointsRef.current = features;
          pointsLoadedRef.current = true;
          setPointsLoaded(true);
          setPoints(features);
          setPointsState("ready");
        }
        return features;
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return null;
        if (!signal?.aborted) {
          setPointsState("error");
          setPointsError("公示地点データの読み込みに失敗しました。");
        }
        return null;
      } finally {
        pointsLoadingRef.current = false;
        pointsRequestRef.current = null;
      }
    })();
    pointsRequestRef.current = request;
    return request;
  }, []);

  // Load areas independent of map
  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      const loaded = await loadAreas(ac.signal);
      if (loaded === null && !ac.signal.aborted) return;
    })();
    return () => ac.abort();
  }, [loadAreas]);

  // Initialize map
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

          // if areas already loaded, push them
          if (areasRef.current.length > 0) {
            const src = map.getSource("areas") as { setData?: (d: unknown) => void } | undefined;
            src?.setData?.({ type: "FeatureCollection", features: areasRef.current });
            const outlineSource = map.getSource("outlines") as
              | { setData?: (d: unknown) => void }
              | undefined;
            outlineSource?.setData?.({ type: "FeatureCollection", features: outlinesRef.current });
          }
          if (pointsRef.current.length > 0) {
            const src = map.getSource("points") as { setData?: (d: unknown) => void } | undefined;
            src?.setData?.({ type: "FeatureCollection", features: pointsRef.current });
          }
          updateSelectionSource();

          if (map.getZoom() >= 9) void loadPoints();
        });

        const onMoveEnd = () => {
          if (cancelled) return;
          if (map.getZoom() < 10 && selectionRef.current?.kind === "point") {
            setSelection(null);
          }
          applyZoomState(map);
          if (map.getZoom() >= 9) void loadPoints();
        };
        map.on("moveend", onMoveEnd);

        const onAreaClick = (e: {
          features?: Array<{ properties?: unknown }>;
          point: { x: number; y: number };
        }) => {
          if (cancelled) return;
          // prefer point at this location
          const pointHits = map.queryRenderedFeatures(
            [
              [e.point.x - 6, e.point.y - 6],
              [e.point.x + 6, e.point.y + 6],
            ],
            { layers: pointsLoadedRef.current ? ["points-circle"] : [] },
          );
          if (pointHits.length > 0) {
            const id = (pointHits[0].properties as { id?: string } | undefined)?.id;
            if (id) {
              setSelection({ kind: "point", id });
              return;
            }
          }
          const props = e.features?.[0]?.properties as
            | { code?: string; zone?: "inside" | "outside"; stationId?: string | null }
            | undefined;
          if (props?.code)
            setSelection({
              kind: "area",
              code: props.code,
              zone: props.zone ?? "all",
              stationId: props.stationId ?? null,
            });
        };

        map.on("click", "areas-fill", onAreaClick);
        map.on("click", "areas-fill-inside", onAreaClick);
        map.on("click", "areas-outline", onAreaClick);

        map.on("click", "points-circle", (e: { features?: Array<{ properties?: unknown }> }) => {
          if (cancelled) return;
          const id = (e.features?.[0]?.properties as { id?: string } | undefined)?.id;
          if (id) setSelection({ kind: "point", id });
        });

        map.on("click", (e: { point: { x: number; y: number } }) => {
          if (cancelled) return;
          if (pointsLoadedRef.current && map.getZoom() >= 10) {
            const candidates = map.queryRenderedFeatures(
              [
                [e.point.x - 20, e.point.y - 20],
                [e.point.x + 20, e.point.y + 20],
              ],
              { layers: ["points-circle"] },
            );
            const nearest = candidates
              .filter((candidate) => candidate.geometry.type === "Point")
              .map((candidate) => {
                const coord = (candidate.geometry as Point).coordinates;
                const projected = map.project([coord[0], coord[1]]);
                return {
                  id: candidate.properties?.id,
                  distance: Math.hypot(projected.x - e.point.x, projected.y - e.point.y),
                };
              })
              .filter((candidate) => candidate.distance <= 20 && typeof candidate.id === "string")
              .sort((a, b) => a.distance - b.distance)[0];
            if (nearest) {
              setSelection({ kind: "point", id: nearest.id });
              return;
            }
          }
          const layers = [
            "areas-fill",
            "areas-fill-inside",
            "areas-outline",
            ...(pointsLoadedRef.current ? ["points-circle"] : []),
          ];
          const hits = map.queryRenderedFeatures(
            [
              [e.point.x - 4, e.point.y - 4],
              [e.point.x + 4, e.point.y + 4],
            ],
            { layers },
          );
          if (hits.length === 0) setSelection(null);
        });

        for (const layer of ["areas-fill", "areas-fill-inside", "areas-outline", "points-circle"]) {
          map.on("mouseenter", layer, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layer, () => {
            map.getCanvas().style.cursor = "";
          });
        }

        map.on("error", (event) => {
          console.error("地図の読み込みエラー", event.error);
        });

        observer = new ResizeObserver(() => {
          map.resize();
        });
        observer.observe(container);
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          setMapError(
            "地図の初期化に失敗しました（WebGLが利用できない可能性があります）。地域一覧は利用できます。",
          );
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (localMap) {
        localMap.remove();
      }
      if (mapRef.current === localMap) mapRef.current = null;
    };
  }, [applyZoomState, loadPoints, updateSelectionSource]);

  // Push areas into map when they arrive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("areas") as { setData?: (d: unknown) => void } | undefined;
    src?.setData?.({ type: "FeatureCollection", features: areas });
    updateSelectionSource();
  }, [areas, mapReady, updateSelectionSource]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("outlines") as { setData?: (d: unknown) => void } | undefined;
    source?.setData?.({ type: "FeatureCollection", features: outlines });
  }, [outlines, mapReady]);

  // Push points into map when they arrive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("points") as { setData?: (d: unknown) => void } | undefined;
    src?.setData?.({ type: "FeatureCollection", features: points });
    updateSelectionSource();
    applyZoomState(map);
  }, [points, mapReady, updateSelectionSource, applyZoomState]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty("areas-fill", "visibility", "visible");
    map.setPaintProperty(
      "areas-fill",
      "fill-opacity",
      showPoints(zoom, pointsState, pointsLoaded) ? 0.24 : 0.72,
    );
    map.setLayoutProperty("areas-fill-inside", "visibility", "visible");
    map.setPaintProperty(
      "areas-fill-inside",
      "fill-opacity",
      showPoints(zoom, pointsState, pointsLoaded) ? 0.24 : 0.72,
    );
  }, [zoom, pointsState, pointsLoaded, mapReady]);

  // Update selection highlight
  useEffect(() => {
    updateSelectionSource();
  }, [selection, updateSelectionSource]);

  // Escape to clear selection / close panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (panelOpen) {
          setPanelOpen(false);
          listButtonRef.current?.focus();
        }
        setSelection(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panelOpen]);

  const flyTo = useCallback((center: [number, number], targetZoom: number) => {
    const map = mapRef.current;
    if (!map) return;
    const duration = reducedMotionRef.current ? 0 : 900;
    map.easeTo({ center, zoom: targetZoom, duration });
  }, []);

  const fitJapan = useCallback(() => {
    actionRef.current++;
    const map = mapRef.current;
    setSelection(null);
    setPanelOpen(false);
    if (!map) return;
    const duration = reducedMotionRef.current ? 0 : 700;
    map.fitBounds(INITIAL_BOUNDS, { padding: 20, duration });
  }, []);

  const selectArea = useCallback((code: string) => {
    setSelection({ kind: "area", code, zone: "all", stationId: null });
  }, []);

  const selectPoint = useCallback(
    (id: string) => {
      setSelection({ kind: "point", id });
      const p = pointsRef.current.find((x) => x.properties.id === id);
      if (p) {
        flyTo(
          p.geometry.coordinates as [number, number],
          Math.max(mapRef.current?.getZoom() ?? 11, 12),
        );
      }
    },
    [flyTo],
  );

  const focusArea = useCallback(
    async (code: string) => {
      setSelection({ kind: "area", code, zone: "all", stationId: null });
      setPanelOpen(false);
      const area = areasRef.current.find((a) => a.properties.code === code);
      // ensure points loaded for later (detail is shown immediately)
      if (!pointsLoadedRef.current) void loadPoints();
      if (!area) return;
      const map = mapRef.current;
      if (!map) return;
      // zoom to bounds of area
      try {
        const ml = maplibreRef.current;
        if (!ml) return;
        const bounds = new ml.LngLatBounds();
        const cityAreas = areasRef.current.filter(
          (candidate) => candidate.properties.code === code,
        );
        for (const cityArea of cityAreas) {
          const geom = cityArea.geometry;
          const rings: number[][][] =
            geom.type === "Polygon" ? geom.coordinates : geom.coordinates.flat();
          for (const ring of rings) {
            for (const coord of ring) bounds.extend(coord as [number, number]);
          }
        }
        if (!bounds.isEmpty()) {
          const duration = reducedMotionRef.current ? 0 : 800;
          map.fitBounds(bounds, { padding: 60, maxZoom: 10.5, duration });
        }
      } catch {
        // ignore
      }
    },
    [loadPoints],
  );

  const zoomToAreaPoints = useCallback(
    async (area: AreaFeature) => {
      const action = ++actionRef.current;
      let pts = pointsRef.current;
      if (!pointsLoadedRef.current) {
        const loaded = await loadPoints();
        if (loaded) pts = loaded;
      }
      if (action !== actionRef.current) return;
      const areaPoints = pts.filter(
        (p) =>
          p.properties.code === area.properties.code &&
          ((selectionRef.current?.kind === "area" && selectionRef.current.zone === "all") ||
            (p.properties.zone === area.properties.zone &&
              p.properties.stationId === area.properties.stationId)),
      );
      if (areaPoints.length === 0) return;
      const targetMedian =
        selectionRef.current?.kind === "area" && selectionRef.current.zone === "all"
          ? (area.properties.totalMedian ?? null)
          : area.properties.median;
      let target = areaPoints[0];
      if (targetMedian != null) {
        target = areaPoints.reduce((best, p) => {
          const bd = Math.abs(best.properties.price - targetMedian);
          const pd = Math.abs(p.properties.price - targetMedian);
          if (pd < bd) return p;
          if (pd === bd && p.properties.price < best.properties.price) return p;
          return best;
        }, areaPoints[0]);
      }
      setSelection({ kind: "point", id: target.properties.id });
      flyTo(target.geometry.coordinates as [number, number], 11);
    },
    [loadPoints, flyTo],
  );

  const openPanel = () => {
    lastFocusRef.current = (document.activeElement as HTMLElement) ?? null;
    setPanelOpen(true);
  };
  const closePanel = () => {
    setPanelOpen(false);
    (lastFocusRef.current ?? listButtonRef.current)?.focus();
  };

  // focus management for panel
  useEffect(() => {
    if (panelOpen) {
      const first = panelRef.current?.querySelector<HTMLElement>("button, select, [href]");
      first?.focus();
    }
  }, [panelOpen]);

  // focus detail close when selection appears/changes
  useEffect(() => {
    const prev = prevSelectionRef.current;
    prevSelectionRef.current = selection;
    if (!selection) return;
    const changed =
      !prev ||
      prev.kind !== selection.kind ||
      (prev.kind === "area" &&
        selection.kind === "area" &&
        (prev.code !== selection.code ||
          prev.zone !== selection.zone ||
          prev.stationId !== selection.stationId)) ||
      (prev.kind === "point" && selection.kind === "point" && prev.id !== selection.id);
    if (!changed) return;
    // delay slightly to let panel render
    const t = window.setTimeout(() => detailCloseRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [selection]);

  const showPointLayer = showPoints(zoom, pointsState, pointsLoaded);
  const legendTitle = showPointLayer ? "公示地点の価格" : "JR駅15分圏別中央値";

  return (
    <div className="map-shell">
      <div className="map-toolbar">
        <div className="map-toolbar-left">
          <button type="button" className="btn btn-secondary" onClick={fitJapan}>
            全国に戻る
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            ref={listButtonRef}
            onClick={openPanel}
            aria-expanded={panelOpen}
            aria-controls="area-panel"
          >
            地域一覧
          </button>
          <span className="zoom-hint" aria-live="polite">
            {showPointLayer ? "地点表示（背景色は駅圏別中央値）" : "JR駅15分圏別の中央値表示"}
          </span>
        </div>
        <div className="map-toolbar-right">
          {areasState === "loading" && <span className="status-pill">行政区域を読み込み中…</span>}
          {pointsState === "loading" && zoom >= 10 && (
            <span className="status-pill">公示地点を読み込み中…</span>
          )}
        </div>
      </div>

      <div className="map-stage-wrap">
        <div className="map-stage">
          <div className="map-canvas-wrap">
            <div
              ref={containerRef}
              className="map-canvas"
              role="application"
              aria-label="地価マップ。JR駅から徒歩15分相当の範囲別中央値と公示地点を表示します。"
              tabIndex={0}
            />
            {mapError && (
              <div className="map-overlay-message" role="status">
                <p>{mapError}</p>
              </div>
            )}
            {areasState === "error" && (
              <div className="map-overlay-message" role="alert">
                <p>{areasError ?? "行政区域データの読み込みに失敗しました。"}</p>
                <button type="button" className="btn btn-primary" onClick={retryAreas}>
                  再試行
                </button>
              </div>
            )}
            {pointsState === "error" && (
              <div className="map-notice map-notice-error" role="status">
                <span>{pointsError ?? "公示地点データの読み込みに失敗しました。"}</span>
                <button type="button" className="btn-link" onClick={() => void loadPoints()}>
                  再試行
                </button>
              </div>
            )}
            {showPointLayer && noPointsInView && pointsState === "ready" && (
              <div className="map-notice" role="status">
                表示範囲に公示地点がありません
              </div>
            )}

            <MapLegend title={legendTitle} hasSelection={selection !== null} />
          </div>

          {selection && (
            <aside className="detail-panel" aria-label="選択中の情報">
              <div className="detail-header">
                <p className="detail-kicker">
                  {selection.kind === "area" ? "市区町村" : "公示地点"}
                </p>
                <button
                  ref={detailCloseRef}
                  type="button"
                  className="btn-icon"
                  onClick={() => setSelection(null)}
                  aria-label="閉じる"
                >
                  ×
                </button>
              </div>
              {selectedArea && (
                <div className="detail-body">
                  <h2 className="detail-title">
                    {selectedArea.properties.name || selectedArea.properties.code}
                  </h2>
                  <dl className="detail-dl">
                    <div>
                      <dt>中央値</dt>
                      <dd className="detail-price">
                        {formatPrice(selectedArea.properties.median)}
                      </dd>
                    </div>
                    <div>
                      <dt>公示地点数</dt>
                      <dd>{selectedArea.properties.count} 件</dd>
                    </div>
                  </dl>
                  <div className="zone-comparison" aria-label="駅別・圏外の比較">
                    <button
                      type="button"
                      className={`zone-row ${selection?.kind === "area" && selection.zone === "all" ? "is-selected" : ""}`}
                      aria-pressed={selection?.kind === "area" && selection.zone === "all"}
                      onClick={() => selectArea(selectedArea.properties.code)}
                    >
                      <span>市区町村全体</span>
                      <span>
                        {formatPrice(selectedArea.properties.totalMedian ?? null)} ・{" "}
                        {selectedArea.properties.totalCount ?? 0}地点
                      </span>
                    </button>
                    {selectedAreaZones
                      .filter((a) => a.properties.zone === "inside")
                      .sort(
                        (a, b) =>
                          (a.properties.stationName ?? "").localeCompare(
                            b.properties.stationName ?? "",
                            "ja",
                          ) ||
                          (a.properties.stationId ?? "").localeCompare(
                            b.properties.stationId ?? "",
                          ),
                      )
                      .map((a) => (
                        <button
                          key={`${a.properties.code}:${a.properties.stationId}`}
                          type="button"
                          className={`zone-row ${selection?.kind === "area" && selection.zone === "inside" && selection.stationId === a.properties.stationId ? "is-selected" : ""}`}
                          aria-pressed={
                            selection?.kind === "area" &&
                            selection.zone === "inside" &&
                            selection.stationId === a.properties.stationId
                          }
                          onClick={() =>
                            setSelection({
                              kind: "area",
                              code: a.properties.code,
                              zone: "inside",
                              stationId: a.properties.stationId ?? null,
                            })
                          }
                        >
                          <span>{a.properties.stationName}駅・1.2km圏</span>
                          <span>
                            {formatPrice(a.properties.median)} ・ {a.properties.count}地点
                          </span>
                        </button>
                      ))}
                    {selectedAreaZones
                      .filter((a) => a.properties.zone === "outside")
                      .map((a) => (
                        <button
                          key={`${a.properties.code}:outside`}
                          type="button"
                          className={`zone-row ${selection?.kind === "area" && selection.zone === "outside" ? "is-selected" : ""}`}
                          aria-pressed={selection?.kind === "area" && selection.zone === "outside"}
                          onClick={() =>
                            setSelection({
                              kind: "area",
                              code: a.properties.code,
                              zone: "outside",
                              stationId: null,
                            })
                          }
                        >
                          <span>JR駅1.2km圏外</span>
                          <span>
                            {formatPrice(a.properties.median)} ・ {a.properties.count}地点
                          </span>
                        </button>
                      ))}
                  </div>
                  {selectedArea.properties.count > 0 ? (
                    <div className="detail-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void zoomToAreaPoints(selectedArea)}
                      >
                        公示地点へ拡大
                      </button>
                    </div>
                  ) : (
                    <p className="detail-muted">この区域には住宅地の公示地点データがありません。</p>
                  )}
                  {selectedAreaPoints.length > 0 && (
                    <div className="detail-points">
                      <h3 className="detail-subhead">地点一覧</h3>
                      <ul className="point-list">
                        {selectedAreaPoints.map((p) => (
                          <li key={p.properties.id}>
                            <button
                              type="button"
                              className={`point-list-item ${selection?.kind === "point" && selection.id === p.properties.id ? "is-selected" : ""}`}
                              onClick={() => selectPoint(p.properties.id)}
                            >
                              <span className="point-address">{p.properties.address}</span>
                              <span className="point-price">{formatPrice(p.properties.price)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {selectedPoint && (
                <div className="detail-body">
                  <h2 className="detail-title">{selectedPoint.properties.address}</h2>
                  <dl className="detail-dl">
                    <div>
                      <dt>価格</dt>
                      <dd className="detail-price">
                        {formatPrice(selectedPoint.properties.price)}
                      </dd>
                    </div>
                  </dl>
                  <p className="detail-muted">2026年 地価公示・住宅地</p>
                  <p className="detail-muted">
                    {selectedPoint.properties.zone === "inside"
                      ? `${selectedPoint.properties.stationName}駅から直線1.2km以内`
                      : "JR駅から直線1.2km圏外"}
                  </p>
                  {(() => {
                    const area = areas.find(
                      (a) => a.properties.code === selectedPoint.properties.code,
                    );
                    if (!area) return null;
                    return (
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() =>
                          setSelection({
                            kind: "area",
                            code: area.properties.code,
                            zone: selectedPoint.properties.zone ?? "all",
                            stationId: selectedPoint.properties.stationId ?? null,
                          })
                        }
                      >
                        {area.properties.name || area.properties.code} の中央値を見る
                      </button>
                    );
                  })()}
                </div>
              )}
            </aside>
          )}
        </div>

        {panelOpen && (
          <div className="panel-backdrop" role="presentation" onClick={closePanel}>
            <section
              id="area-panel"
              className="area-panel"
              aria-label="地域一覧"
              ref={panelRef}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="area-panel-header">
                <div>
                  <p className="detail-kicker">地域一覧</p>
                  <h2 className="area-panel-title">市区町村を選ぶ</h2>
                </div>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={closePanel}
                  aria-label="地域一覧を閉じる"
                >
                  ×
                </button>
              </div>
              <div className="area-panel-body">
                <label className="field">
                  <span className="field-label">都道府県</span>
                  <select
                    className="field-select"
                    value={effectivePrefFilter}
                    onChange={(e) => setPrefFilter(e.target.value)}
                  >
                    {prefOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="area-list" aria-label={`${effectivePrefFilter}の市区町村`}>
                  {areasState === "loading" && <p className="muted">読み込み中…</p>}
                  {areasState === "error" && (
                    <div>
                      <p className="muted">行政区域データを読み込めませんでした。</p>
                      <button type="button" className="btn-link" onClick={retryAreas}>
                        再試行
                      </button>
                    </div>
                  )}
                  {areasState === "ready" && (
                    <ul className="area-list-items">
                      {filteredAreas.map((a) => {
                        const pref = prefName(a.properties.name);
                        const name = cityName(a.properties.name, pref) || a.properties.name;
                        return (
                          <li key={a.properties.code || a.properties.name}>
                            <button
                              type="button"
                              className={`area-list-item ${selection?.kind === "area" && selection.code === a.properties.code ? "is-selected" : ""}`}
                              onClick={() => {
                                setPanelOpen(false);
                                void focusArea(a.properties.code);
                              }}
                            >
                              <span className="area-list-name">{name}</span>
                              <span className="area-list-meta">
                                <span className="area-list-price">
                                  {formatPrice(a.properties.median)}
                                </span>
                                <span className="area-list-count">{a.properties.count}地点</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
