import { borderFeatures, zonePrefectureFeature } from "@/lib/land-price/borders";
import type { GeoJSONSource } from "maplibre-gl";
import {
  detailKey,
  neededDetails,
  readDetails,
  type Bounds,
  type OverviewArea,
} from "@/lib/land-price/area-details";

export type DetailState = "idle" | "loading" | "error";

function detailUpdates(data: unknown, expected: OverviewArea[]) {
  const update = readDetails(data, expected);
  const borders = update.flatMap(
    ({ newGeometry, municipal, prefectural, zonePrefectureLines }, i) => {
      const features =
        municipal === undefined && prefectural === undefined
          ? []
          : borderFeatures({
              properties: expected[i].properties,
              geometry: newGeometry,
              municipal,
              prefectural,
            });
      const zone = zonePrefectureFeature({
        properties: expected[i].properties,
        zonePrefectureLines,
      });
      return [...features, ...(zone ? [zone] : [])].map((f) => ({
        id: String(f.id),
        newGeometry: f.geometry,
      }));
    },
  );
  return { update: update.map(({ id, newGeometry }) => ({ id, newGeometry })), borders };
}
export function createAreaLoader(
  areas: OverviewArea[],
  source: Pick<GeoJSONSource, "updateData">,
  suffix: string,
  onState: (state: DetailState) => void,
  onUpdate: () => void,
) {
  const refinable = areas.filter((area) => !area.fullResolution || area.zonePrefectureDetail);
  const groups = new Map<string, OverviewArea[]>();
  for (const area of refinable) {
    const key = detailKey(area.bbox);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(area);
  }
  const geometries = new Map<string, OverviewArea["geometry"]>();
  const cache = new Map<string, ReturnType<typeof detailUpdates>>();
  const applied = new Set<string>();
  let applying = false;
  let applyFailed = false;
  const failed = new Set<string>();
  const pending = new Map<string, AbortController>();
  let wanted: string[] = [];
  let disposed = false;
  let detailed = false;

  // Keep worker writes serial. After each write, pump checks the latest zoom
  // again, including when a zoom-out happened during updateData.
  async function apply(keys: string[], showDetail: boolean) {
    applying = true;
    try {
      const batches = keys.map((key) => {
        if (showDetail) return cache.get(key)!;
        const group = groups.get(key)!;
        return {
          update: group.map((a) => ({
            id: a.properties.areaId,
            // Restore the initially displayed face: the coastal fill when
            // present, not the pre-clip geometry.
            newGeometry: a.coastalDisplay?.fill ?? a.geometry,
          })),
          borders: group
            .flatMap((a) => {
              const zone = zonePrefectureFeature(a);
              return [...borderFeatures(a), ...(zone ? [zone] : [])];
            })
            .map((f) => ({
              id: String(f.id),
              newGeometry: f.geometry,
            })),
        };
      });
      await source.updateData({
        update: batches.flatMap(({ update, borders }) => [...update, ...borders]),
      });
      if (disposed) return;
      for (const key of keys) {
        if (showDetail) applied.add(key);
        else applied.delete(key);
        for (const { id, newGeometry } of cache.get(key)!.update) {
          if (showDetail) geometries.set(id, newGeometry);
          else geometries.delete(id);
        }
      }
      onUpdate();
    } catch (error) {
      console.warn("区域境界を地図に反映できませんでした", keys, error);
      applyFailed = true;
    } finally {
      applying = false;
      pump();
    }
  }

  async function load(key: string, signal: AbortSignal) {
    const url = `/data/2026/area-detail-${key}.geojson${suffix}`;
    async function request(cacheMode: RequestCache) {
      const response = await fetch(url, { signal, cache: cacheMode });
      if (!response.ok) throw new Error(`区域境界の取得に失敗しました (${response.status})`);
      const data = await response.json();
      if (!signal.aborted) cache.set(key, detailUpdates(data, groups.get(key)!));
    }
    try {
      try {
        await request("default");
      } catch {
        // Retry once without reusing a stale or incomplete response.
        if (!signal.aborted) await request("reload");
      }
    } catch (error) {
      if (!signal.aborted) {
        failed.add(key);
        console.warn("区域境界を読み込めませんでした", url, error);
      }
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
      if (cache.has(key) || failed.has(key) || pending.has(key)) continue;
      const controller = new AbortController();
      pending.set(key, controller);
      void load(key, controller.signal);
    }
    if (!applying && !applyFailed && !pending.size && !failed.size) {
      const keys = detailed ? wanted.filter((key) => !applied.has(key)) : [...applied];
      if (keys.length) void apply(keys, detailed);
    }
    onState(pending.size || applying ? "loading" : failed.size || applyFailed ? "error" : "idle");
  }

  return {
    geometries,
    refresh(viewport: Bounds | null, selectedId?: string) {
      detailed = viewport !== null;
      applyFailed = false;
      wanted = viewport ? neededDetails(refinable, viewport, selectedId) : [];
      for (const [key, controller] of pending) {
        if (!wanted.includes(key)) {
          controller.abort();
          pending.delete(key);
        }
      }
      failed.clear();
      pump();
    },
    retry() {
      failed.clear();
      applyFailed = false;
      pump();
    },
    dispose() {
      disposed = true;
      for (const controller of pending.values()) controller.abort();
    },
  };
}
