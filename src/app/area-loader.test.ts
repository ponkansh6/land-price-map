import type { Polygon } from "geojson";
import { afterEach, expect, test, vi } from "vitest";
import {
  type OverviewArea,
  geometryBounds,
  neededDetails,
  readDetails,
} from "@/lib/land-price/area-details";
import { SCHEMA_VERSION } from "@/lib/land-price/schema";
import { createAreaLoader } from "./area-loader";

function area(code: string, west: number): OverviewArea & { geometry: Polygon } {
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

test("詳細読込で市区町村境・県境・残りの輪郭を新しい座標に更新し、不正な辺配列を拒否する", async () => {
  const rectArea = area("12101", 139.9);
  rectArea.geometry = {
    type: "Polygon",
    coordinates: [
      [
        [139.9, 35],
        [140.3, 35],
        [140.3, 35.5],
        [139.9, 35.5],
        [139.9, 35],
      ],
    ],
  };
  rectArea.bbox = geometryBounds(rectArea.geometry);
  const detail = (municipal: unknown, prefectural: unknown) => ({
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: rectArea.properties.areaId,
        geometry: rectArea.geometry,
        properties: null,
        municipal,
        prefectural,
      },
    ],
  });
  const updateData = vi.fn().mockResolvedValue(undefined);
  const status = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(detail([0, 1], [1, 2]))));
  const loader = createAreaLoader([rectArea], { updateData }, "", status, vi.fn());
  loader.refresh(rectArea.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  const update = updateData.mock.calls[0][0].update;
  expect(update.map((u: { id: string }) => u.id)).toEqual([
    rectArea.properties.areaId,
    "municipal:" + rectArea.properties.areaId,
    "prefecture:" + rectArea.properties.areaId,
    "other-outline:" + rectArea.properties.areaId,
  ]);
  expect(update[1].newGeometry.coordinates).toEqual([
    [
      [139.9, 35],
      [140.3, 35],
    ],
  ]);
  expect(update[2].newGeometry.coordinates).toEqual([
    [
      [140.3, 35],
      [140.3, 35.5],
    ],
  ]);
  expect(update[3].newGeometry.coordinates).toEqual([
    [
      [140.3, 35.5],
      [139.9, 35.5],
      [139.9, 35],
    ],
  ]);
  loader.dispose();
  for (const bad of [[0], [-1, 1], [0.5, 1], [2, 1], [0, 0]]) {
    const badUpdate = vi.fn().mockResolvedValue(undefined);
    const badStatus = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(detail(bad, []))));
    const badLoader = createAreaLoader(
      [rectArea],
      { updateData: badUpdate },
      "",
      badStatus,
      vi.fn(),
    );
    badLoader.refresh(rectArea.bbox);
    await vi.waitFor(() => expect(badStatus).toHaveBeenLastCalledWith("error"));
    expect(badUpdate).not.toHaveBeenCalled();
    badLoader.dispose();
  }
});

test("詳細の取得は選択地域から最大4並列で、空きができると次へ進む", async () => {
  const areas = Array.from({ length: 5 }, (_, i) => area(String(i), 135 + i));
  const first = Promise.withResolvers<Response>();
  const fetchMock = vi
    .fn()
    .mockReturnValue(new Promise(() => {}))
    .mockReturnValueOnce(first.promise);
  vi.stubGlobal("fetch", fetchMock);
  const loader = createAreaLoader(
    areas,
    { updateData: vi.fn().mockResolvedValue(undefined) },
    "",
    vi.fn(),
    vi.fn(),
  );
  loader.refresh([135, 34, 141, 36], areas[4].properties.areaId);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(fetchMock.mock.calls[0][0]).toContain("139-35");
  first.resolve(Response.json(collection(areas[4])));
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
  loader.dispose();
});

test("詳細の反映中に縮小すると線と面を概要に戻し、再拡大で再利用する", async () => {
  const overview = { ...a, geometry: b.geometry, municipal: [0, 1], prefectural: [] };
  const data = collection(a);
  Object.assign(data.features[0], { municipal: [], prefectural: [1, 2] });
  const fetchMock = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal("fetch", fetchMock);
  const applying = Promise.withResolvers<void>();
  const updateData = vi.fn().mockReturnValueOnce(applying.promise).mockResolvedValue(undefined);
  const loader = createAreaLoader([overview], { updateData }, "", vi.fn(), vi.fn());
  loader.refresh(a.bbox);
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledOnce());
  loader.refresh(null, a.properties.areaId);
  applying.resolve();
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledTimes(2));
  const restored = updateData.mock.calls[1][0].update;
  expect(restored[0].newGeometry).toEqual(b.geometry);
  expect(restored[1].newGeometry.coordinates).toEqual([b.geometry.coordinates[0].slice(0, 2)]);
  expect(loader.geometries.size).toBe(0);
  loader.refresh(a.bbox);
  await vi.waitFor(() => expect(loader.geometries.get(a.properties.areaId)).toEqual(a.geometry));
  expect(fetchMock).toHaveBeenCalledOnce();
  loader.dispose();
});

test("詳細の一時的な取得失敗はキャッシュを使わず再試行し、成功時は警告を出さない", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(collection(a)));
  vi.stubGlobal("fetch", fetchMock);
  const status = vi.fn();
  const updateData = vi.fn().mockResolvedValue(undefined);
  const loader = createAreaLoader([a], { updateData }, "", status, vi.fn());
  loader.refresh(a.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  expect(status).not.toHaveBeenCalledWith("error");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][1].cache).toBe("reload");
  expect(updateData).toHaveBeenCalledOnce();
  loader.dispose();
});

test("取得失敗が続いても再試行は1回までとし、次のズームで同じ地域を再取得する", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  const status = vi.fn();
  const loader = createAreaLoader(
    [a],
    { updateData: vi.fn().mockResolvedValue(undefined) },
    "",
    status,
    vi.fn(),
  );
  loader.refresh(a.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("error"));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  fetchMock.mockResolvedValueOnce(Response.json(collection(a)));
  loader.refresh(a.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  expect(fetchMock).toHaveBeenCalledTimes(3);
  loader.dispose();
});

import { hasBounds } from "@/lib/land-price/area-details";
test("概要・詳細の駅圏内県境を検証し、片方だけの欠落と不正座標を拒否する", () => {
  const station = {
    ...a,
    properties: { ...a.properties, areaId: "station:000001", kind: "station" as const },
  } as unknown as OverviewArea & { geometry: Polygon };
  const lines = [
    [
      [140, 35],
      [140, 35.5],
    ],
  ];
  const detailWith = (zonePrefectureLines: unknown) => ({
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: station.properties.areaId,
        geometry: station.geometry,
        properties: null,
        ...(zonePrefectureLines === undefined ? {} : { zonePrefectureLines }),
      },
    ],
  });
  const overview = { ...station, zonePrefectureLines: [] as number[][][] };
  expect(hasBounds(overview)).toBe(true);
  expect(readDetails(detailWith(lines), [overview])[0].zonePrefectureLines).toEqual(lines);
  expect(readDetails(detailWith([]), [overview])[0].zonePrefectureLines).toEqual([]);
  expect(readDetails(detailWith(undefined), [station])[0].zonePrefectureLines).toBeUndefined();
  expect(() => readDetails(detailWith(undefined), [overview])).toThrow();
  expect(() => readDetails(detailWith(lines), [station])).toThrow();
  for (const bad of [
    [[[140, 35]]],
    [
      [
        [140, 35],
        [140, 35],
      ],
    ],
    [
      [
        [140, 35],
        [999, 35],
      ],
    ],
    [
      [
        [140, 35],
        [140, Number.NaN],
      ],
    ],
    "line",
  ]) {
    expect(hasBounds({ ...station, zonePrefectureLines: bad } as never)).toBe(false);
    expect(() => readDetails(detailWith(bad), [overview])).toThrow();
  }
  expect(overview.properties).toEqual(station.properties);
});

test("概要→詳細→概要→再拡大で駅圏内県境が面と同期し古い線が残らない", async () => {
  const overviewLines = [
    [
      [140, 35],
      [140, 35.2],
    ],
  ];
  const detailLines = [
    [
      [140, 35],
      [140, 35.5],
    ],
  ];
  const station = {
    ...a,
    properties: { ...a.properties, areaId: "station:000001", kind: "station" as const },
    zonePrefectureLines: overviewLines,
  } as unknown as OverviewArea & { geometry: Polygon };
  const data = {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: station.properties.areaId,
        geometry: station.geometry,
        properties: null,
        zonePrefectureLines: detailLines,
      },
    ],
  };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal("fetch", fetchMock);
  const updateData = vi.fn().mockResolvedValue(undefined);
  const status = vi.fn();
  const loader = createAreaLoader([station], { updateData }, "", status, vi.fn());
  const lineUpdates = () =>
    updateData.mock.calls.map((call) =>
      call[0].update.find((u: { id: string }) => u.id === "zone-prefecture:station:000001"),
    );
  loader.refresh(station.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  expect(lineUpdates()).toEqual([
    {
      id: "zone-prefecture:station:000001",
      newGeometry: { type: "MultiLineString", coordinates: detailLines },
    },
  ]);
  loader.refresh(null);
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledTimes(2));
  expect(lineUpdates()[1].newGeometry.coordinates).toEqual(overviewLines);
  loader.refresh(station.bbox);
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledTimes(3));
  expect(lineUpdates()[2].newGeometry.coordinates).toEqual(detailLines);
  expect(fetchMock).toHaveBeenCalledOnce();
  loader.dispose();
});

test("面が最終形状でも線だけ詳細がある区域は詳細を取得する", async () => {
  const station = {
    ...a,
    properties: { ...a.properties, areaId: "station:000001", kind: "station" as const },
    fullResolution: true as const,
    zonePrefectureLines: [] as number[][][],
    zonePrefectureDetail: true as const,
  } as unknown as OverviewArea & { geometry: Polygon };
  expect(hasBounds(station)).toBe(true);
  const data = {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: station.properties.areaId,
        geometry: station.geometry,
        properties: null,
        zonePrefectureLines: [
          [
            [140, 35],
            [140, 35.5],
          ],
        ],
      },
    ],
  };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal("fetch", fetchMock);
  const updateData = vi.fn().mockResolvedValue(undefined);
  const status = vi.fn();
  const loader = createAreaLoader([station], { updateData }, "", status, vi.fn());
  loader.refresh(station.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(
    updateData.mock.calls[0][0].update.find(
      (u: { id: string }) => u.id === "zone-prefecture:station:000001",
    ).newGeometry.coordinates,
  ).toEqual([
    [
      [140, 35],
      [140, 35.5],
    ],
  ]);
  loader.dispose();
});

test("沿岸fillがMultiPolygonの駅圏は線だけ詳細でも検証を通る", () => {
  const fill = {
    type: "MultiPolygon" as const,
    coordinates: [
      [
        [
          [140, 35],
          [140.2, 35],
          [140.2, 35.2],
          [140, 35],
        ],
      ],
      [
        [
          [140.3, 35.3],
          [140.4, 35.3],
          [140.4, 35.4],
          [140.3, 35.3],
        ],
      ],
    ],
  };
  const station = {
    ...a,
    properties: { ...a.properties, areaId: "station:000001", kind: "station" as const },
    fullResolution: true as const,
    coastalDisplay: { fill, outline: null },
    zonePrefectureLines: [] as number[][][],
    zonePrefectureDetail: true as const,
  } as unknown as OverviewArea & { geometry: Polygon };
  const data = {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: station.properties.areaId,
        geometry: fill,
        properties: null,
        zonePrefectureLines: [
          [
            [140.1, 35],
            [140.1, 35.1],
          ],
        ],
      },
    ],
  };
  expect(readDetails(data, [station])[0].newGeometry).toEqual(fill);
  // A MultiPolygon detail without a coastal fill is still rejected.
  const { coastalDisplay: _coastal, ...plain } = station;
  expect(() => readDetails(data, [plain])).toThrow();
});

test("沿岸fillの線だけ詳細は縮小復元でも面がfillのまま", async () => {
  const fill = {
    type: "MultiPolygon" as const,
    coordinates: [
      [
        [
          [140, 35],
          [140.2, 35],
          [140.2, 35.2],
          [140, 35],
        ],
      ],
    ],
  };
  const station = {
    ...a,
    properties: { ...a.properties, areaId: "station:000001", kind: "station" as const },
    fullResolution: true as const,
    coastalDisplay: { fill, outline: null },
    zonePrefectureLines: [] as number[][][],
    zonePrefectureDetail: true as const,
  } as unknown as OverviewArea & { geometry: Polygon };
  const data = {
    type: "FeatureCollection",
    schemaVersion: SCHEMA_VERSION,
    features: [
      {
        type: "Feature",
        id: station.properties.areaId,
        geometry: fill,
        properties: null,
        zonePrefectureLines: [
          [
            [140.1, 35],
            [140.1, 35.1],
          ],
        ],
      },
    ],
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
  const updateData = vi.fn().mockResolvedValue(undefined);
  const status = vi.fn();
  const loader = createAreaLoader([station], { updateData }, "", status, vi.fn());
  const faceGeometries = () =>
    updateData.mock.calls.map(
      (call) => call[0].update.find((u: { id: string }) => u.id === "station:000001")?.newGeometry,
    );
  loader.refresh(station.bbox);
  await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith("idle"));
  loader.refresh(null);
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledTimes(2));
  loader.refresh(station.bbox);
  await vi.waitFor(() => expect(updateData).toHaveBeenCalledTimes(3));
  expect(faceGeometries()).toEqual([fill, fill, fill]);
  loader.dispose();
});
