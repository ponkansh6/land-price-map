import { useEffect } from "react";
import type { ListKind } from "./area-list";
import { buildMapStyle, INITIAL_BOUNDS } from "./map-layers";
let workerUrlSet = false;
export type Selection = { areaId: string; pointId: string | null; fitBounds?: boolean } | null;
type MapInstance = import("maplibre-gl").Map;
export function useLandMap({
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
}: {
  mapRef: React.RefObject<MapInstance | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  applyZoomState: (map: MapInstance) => void;
  refreshDetails: (map: MapInstance) => void;
  setMapReady: (ready: boolean) => void;
  setMapError: (message: string) => void;
  setSelection: (selection: Selection) => void;
  setDetailHidden: (hidden: boolean) => void;
  setPanelOpen: (open: boolean) => void;
  setListKind: (kind: ListKind) => void;
  setQuery: (text: string) => void;
}) {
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
  }, [
    applyZoomState,
    refreshDetails,
    setQuery,
    mapRef,
    containerRef,
    setMapReady,
    setMapError,
    setSelection,
    setDetailHidden,
    setPanelOpen,
    setListKind,
  ]);
}
