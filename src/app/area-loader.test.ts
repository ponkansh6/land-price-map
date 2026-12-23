import { afterEach, expect, test, vi } from "vitest";
import {
  type OverviewArea,
  geometryBounds,
  neededDetails,
  readDetails,
} from "@/lib/land-price/area-details";
import { SCHEMA_VERSION } from "@/lib/land-price/schema";
import { createAreaLoader } from "./area-loader";

function area(code: string, west: number): OverviewArea {
  const geometry = {
    type: "Polygon" as const,
    coordinates: [
      [
        [west, 35],
        [west + 0.4, 35],
        [west, 35.5],
        [west, 35],
      ],
    ],
  };
  return {
    type: "Feature",
    geometry,
    bbox: geometryBounds(geometry),
    properties: {
      areaId: "outside:" + code,
      kind: "outside",
      code,
      name: code,
      median: null,
      count: 0,
      l01Count: 0,
      l02Count: 0,
      displayMedian: null,
      displayCount: 0,
      tradeCount: 0,
      tradeWindowQuarters: 0,
      tradeAdjustment: "none",
      tradeEnd: "",
    },
  };
}
const a = area("00001", 139.9);
const b = area("00002", 135);
const collection = (f: OverviewArea) => ({
  type: "FeatureCollection",
  schemaVersion: SCHEMA_VERSION,
  features: [{ type: "Feature", id: f.properties.areaId, geometry: f.geometry, properties: null }],
});

afterEach(() => vi.unstubAllGlobals());

test("全国では詳細を取得せず、選択した区域と画面に一部でも入る区域を優先する", () => {
  const areas = [a, b, area("00003", 140)];
  expect(neededDetails(areas, null)).toEqual([]);
  expect(neededDetails(areas, null, b.properties.areaId)).toEqual(["135-35"]);
  expect(neededDetails(areas, [139.8, 35, 139.95, 36], b.properties.areaId)).toEqual([
    "135-35",
    "140-35",
  ]);
  expect(neededDetails(areas, [139, 35, 141, 36])).toEqual(["140-35"]);
});

test("区域の欠落、別地域、範囲違い、古いスキーマを拒否する", () => {
  const data = collection(a);
  expect(() => readDetails(data, [a, b])).toThrow();
  expect(() => readDetails(data, [b])).toThrow();
  expect(() => readDetails(data, [area("00001", 140.1)])).toThrow();
  expect(() => readDetails({ ...data, schemaVersion: 0 }, [a])).toThrow();
});

test("移動先と重なる通信は共有し、不要な通信を中止して遅れた応答を無視する", async () => {
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  vi.stubGlobal("fetch", fetchMock);
  const updateData = vi.fn().mockResolvedValue(undefined);
  const status = vi.fn();
  const loader = createAreaLoader([a, b], { updateData }, "", status, vi.fn());
  loader.refresh([134, 34, 141, 36]);
  loader.refresh([134, 34, 136, 36]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(false);
  first.resolve(Response.json(collection(a)));
  second.resolve(Response.json(collection(b)));
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  expect(updateData).toHaveBeenCalledExactlyOnceWith({
    update: [{ id: b.properties.areaId, newGeometry: b.geometry }],
  });
  loader.refresh(null);
  loader.refresh(null, b.properties.areaId);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(loader.geometries.has(a.properties.areaId)).toBe(false);
  loader.dispose();
});

test("全国表示ですでに詳細な形状を使っている区域は再取得しない", () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const loader = createAreaLoader(
    [{ ...a, fullResolution: true }],
    { updateData: vi.fn() },
    "",
    vi.fn(),
    vi.fn(),
  );
  loader.refresh(a.bbox, a.properties.areaId);
  expect(fetchMock).not.toHaveBeenCalled();
  loader.dispose();
});
