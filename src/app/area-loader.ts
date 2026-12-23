import type { GeoJSONSource } from "maplibre-gl";
import {
  detailKey,
  neededDetails,
  readDetails,
  type Bounds,
  type OverviewArea,
} from "@/lib/land-price/area-details";

export type DetailState = "idle" | "loading" | "error";

export function createAreaLoader(
  areas: OverviewArea[],
  source: Pick<GeoJSONSource, "updateData">,
  suffix: string,
  onState: (state: DetailState) => void,
  onUpdate: () => void,
) {
  const refinable = areas.filter((area) => !area.fullResolution);
  const groups = new Map<string, OverviewArea[]>();
  for (const area of refinable) {
    const key = detailKey(area.bbox);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(area);
  }
  const geometries = new Map<string, OverviewArea["geometry"]>();
  const loaded = new Set<string>();
  const failed = new Set<string>();
  const pending = new Map<string, AbortController>();
  let wanted: string[] = [];
  let disposed = false;
  let selectedAreaId: string | undefined;

  async function load(key: string, signal: AbortSignal) {
    try {
      const response = await fetch(`/data/2026/area-detail-${key}.geojson${suffix}`, { signal });
      if (!response.ok) throw new Error("区域境界を取得できませんでした");
      const update = readDetails(await response.json(), groups.get(key)!);
      if (signal.aborted) return;
      await source.updateData({ update });
      if (disposed) return;
      for (const { id, newGeometry } of update) geometries.set(id, newGeometry);
      loaded.add(key);
      if (update.some(({ id }) => id === selectedAreaId)) onUpdate();
    } catch {
      if (!signal.aborted) failed.add(key);
    } finally {
      if (pending.get(key)?.signal === signal) {
        pending.delete(key);
        pump();
      }
    }
  }

  function pump() {
    if (disposed) return;
    for (const key of wanted) {
      if (pending.size >= 4) break;
      if (loaded.has(key) || failed.has(key) || pending.has(key)) continue;
      const controller = new AbortController();
      pending.set(key, controller);
      void load(key, controller.signal);
    }
    onState(pending.size ? "loading" : failed.size ? "error" : "idle");
  }

  return {
    geometries,
    refresh(viewport: Bounds | null, selectedId?: string) {
      selectedAreaId = selectedId;
      wanted = neededDetails(refinable, viewport, selectedId);
      for (const [key, controller] of pending) {
        if (!wanted.includes(key)) {
          controller.abort();
          pending.delete(key);
        }
      }
      for (const key of failed) if (!wanted.includes(key)) failed.delete(key);
      pump();
    },
    retry() {
      failed.clear();
      pump();
    },
    dispose() {
      disposed = true;
      for (const controller of pending.values()) controller.abort();
    },
  };
}
