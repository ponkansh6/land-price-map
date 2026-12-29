import type { Polygon, MultiPolygon } from "geojson";
import { detailKey, geometryBounds } from "../src/lib/land-price/area-details";
import { expect, test, type Page } from "@playwright/test";

const rect = (x0: number, y0: number, x1: number, y1: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ],
});

const areas = {
  type: "FeatureCollection",
  schemaVersion: 9,
  features: [
    {
      type: "Feature",
      geometry: rect(139.5, 35.5, 140.0, 35.9),
      properties: {
        kind: "station",
        areaId: "station:000001",
        stationId: "000001",
        stationName: "S",
        rank: 1,
        passengersPerDay: 100000,
        passengerYear: 2024,
        centerLon: 139.75,
        centerLat: 35.7,
        median: 200000,
        count: 3,
        l01Count: 2,
        l02Count: 1,
        displayCount: 3,
        displayMedian: 200000,
        tradeCount: 0,
        tradeWindowQuarters: 0,
        tradeEnd: "",
        tradeAdjustment: "none",
      },
    },
    {
      type: "Feature",
      geometry: rect(140.7, 35.5, 141.2, 35.9),
      properties: {
        kind: "station",
        areaId: "station:000002",
        stationId: "000002",
        stationName: "T",
        rank: 2,
        passengersPerDay: 1000,
        passengerYear: 2024,
        centerLon: 140.95,
        centerLat: 35.7,
        median: null,
        count: 0,
        l01Count: 0,
        l02Count: 0,
        displayCount: 3,
        displayMedian: 110000,
        tradeCount: 3,
        tradeWindowQuarters: 12,
        tradeEnd: "2026Q2",
        tradeAdjustment: "raw",
      },
    },
    {
      type: "Feature",
      geometry: rect(139.5, 35.0, 140.0, 35.5),
      properties: {
        kind: "outside",
        areaId: "outside:00001",
        code: "00001",
        name: "A県A市",
        median: 30000,
        count: 2,
        l01Count: 1,
        l02Count: 1,
        displayCount: 2,
        displayMedian: 30000,
        tradeCount: 0,
        tradeWindowQuarters: 0,
        tradeEnd: "",
        tradeAdjustment: "none",
      },
    },
    {
      type: "Feature",
      geometry: rect(140.0, 35.0, 140.5, 35.5),
      properties: {
        kind: "outside",
        areaId: "outside:00002",
        code: "00002",
        name: "B県B市",
        median: 90000,
        count: 1,
        l01Count: 0,
        l02Count: 1,
        displayCount: 1,
        displayMedian: 90000,
        tradeCount: 0,
        tradeWindowQuarters: 0,
        tradeEnd: "",
        tradeAdjustment: "none",
      },
    },
    {
      type: "Feature",
      geometry: {
        type: "MultiPolygon",
        coordinates: [
          [
            [
              [140.5, 35.0],
              [140.7, 35.0],
              [140.7, 35.2],
              [140.5, 35.2],
              [140.5, 35.0],
            ],
          ],
          [
            [
              [141.3, 36.0],
              [141.5, 36.0],
              [141.5, 36.2],
              [141.3, 36.2],
              [141.3, 36.0],
            ],
          ],
        ],
      },
      properties: {
        kind: "outside",
        areaId: "outside:00003",
        code: "00003",
        name: "C県C市",
        median: null,
        count: 0,
        l01Count: 0,
        l02Count: 0,
        displayCount: 0,
        displayMedian: null,
        tradeCount: 0,
        tradeWindowQuarters: 0,
        tradeEnd: "",
        tradeAdjustment: "none",
      },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [139.4, 35.4],
            [140.1, 35.4],
            [140.1, 36.0],
            [139.4, 36.0],
            [139.4, 35.4],
          ],
          [
            [139.5, 35.5],
            [140.0, 35.5],
            [140.0, 35.9],
            [139.5, 35.9],
            [139.5, 35.5],
          ],
        ],
      },
      properties: {
        kind: "wide",
        areaId: "wide:000001",
        stationId: "000001",
        stationName: "S",
        rank: 1,
        passengersPerDay: 100000,
        passengerYear: 2024,
        centerLon: 139.75,
        centerLat: 35.7,
        median: 50000,
        count: 1,
        l01Count: 1,
        l02Count: 0,
        displayCount: 1,
        displayMedian: 50000,
        tradeCount: 0,
        tradeWindowQuarters: 0,
        tradeEnd: "",
        tradeAdjustment: "none",
      },
    },
  ],
};

function point(
  id: string,
  code: string,
  address: string,
  price: number,
  source: "L01" | "L02",
  areaId: string,
  coordinates: [number, number],
) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates },
    properties: {
      id,
      code,
      address,
      price,
      source,
      valuationDate: source === "L01" ? "2026-01-01" : "2026-07-01",
      kind: areaId.startsWith("station:")
        ? "station"
        : areaId.startsWith("wide:")
          ? "wide"
          : "outside",
      areaId,
      ...(areaId.startsWith("outside:") ? {} : { stationId: "000001", stationName: "S" }),
    },
  };
}
const points = {
  type: "FeatureCollection",
  schemaVersion: 9,
  features: [
    point("L01:p1", "00001", "A市中央1丁目", 100000, "L01", "station:000001", [139.75, 35.7]),
    point("L02:p2", "00002", "B市駅前2丁目", 300000, "L02", "station:000001", [139.8, 35.72]),
    point("L01:p6", "00003", "C市北6丁目", 200000, "L01", "station:000001", [139.7, 35.68]),
    point("L01:p3", "00001", "A市南3丁目", 20000, "L01", "outside:00001", [139.75, 35.2]),
    point("L02:p4", "00001", "A市南4丁目", 40000, "L02", "outside:00001", [139.8, 35.22]),
    point("L02:p5", "00002", "B市南5丁目", 90000, "L02", "outside:00002", [140.25, 35.2]),
    point("L01:p7", "00001", "A市広域7丁目", 50000, "L01", "wide:000001", [139.75, 35.45]),
  ],
};

const stationButton = (page: Page, _rank: number, name: string) =>
  page.getByRole("button", { name: `${name}駅 15分以内`, exact: true });
const muniButton = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) });

const overviewPath = "**/data/2026/area-overview.geojson*";
const detailPath = "**/data/2026/area-detail-*.geojson*";

async function stubAreas(page: Page, data: typeof areas) {
  const features = data.features.map((f) => ({
    ...f,
    bbox: geometryBounds(f.geometry as Polygon | MultiPolygon),
  }));
  await page.route(overviewPath, (route) => route.fulfill({ json: { ...data, features } }));
  await page.route(detailPath, (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: {
        ...data,
        features: features
          .filter((f) => path.endsWith(`area-detail-${detailKey(f.bbox)}.geojson.br`))
          .map((f) => ({
            type: "Feature",
            id: f.properties.areaId,
            geometry: f.geometry,
            properties: null,
          })),
      },
    });
  });
}

async function stub(page: Page) {
  await stubAreas(page, areas);
  await page.route("**/data/2026/points.geojson*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(points) }),
  );
}
test.beforeEach(async ({ page }) => {
  await stub(page);
});

test("初期表示で凡例と一覧入口が見える", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "地価マップ" })).toBeVisible();
  const map = await page.getByRole("application").boundingBox();
  const legend = await page.getByRole("region", { name: "凡例" }).boundingBox();
  expect(legend!.y).toBeGreaterThanOrEqual(map!.y + map!.height);
  await expect(
    page.getByText("駅圏・広域駅圏・駅圏外の住宅地中央値（一部は土地取引を含む参考値）", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "駅・市区町村" })).toBeVisible();
});

test("駅S→市区町村切替→圏外A→基準地詳細→戻る", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await page.getByLabel("駅名で絞り込み").fill("S");
  await stationButton(page, 1, "S").click();
  await expect(page.getByRole("heading", { name: "S駅" })).toBeVisible();
  await expect(page.getByText("200,000 円/㎡").first()).toBeVisible();
  await expect(page.getByText("3件（公示2・基準地1）")).toBeVisible();
  await expect(page.getByRole("button", { name: /B市駅前2丁目/ })).toBeVisible();

  await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
  await page.getByLabel("市区町村名で絞り込み").fill("A市");
  await muniButton(page, "A県A市").click();
  await expect(page.getByRole("heading", { name: "A県A市" })).toBeVisible();
  await expect(page.getByText("駅圏外の住宅地中央値").first()).toBeVisible();
  await expect(page.getByText("30,000 円/㎡").first()).toBeVisible();
  await expect(page.getByText("2件（公示1・基準地1）")).toBeVisible();
  await expect(page.getByRole("button", { name: /A市中央1丁目/ })).toHaveCount(0);

  await page.getByRole("button", { name: /A市南4丁目/ }).click();
  await expect(page.getByText("地点の詳細")).toBeVisible();
  await expect(page.getByText("都道府県地価調査", { exact: true })).toBeVisible();
  await expect(page.getByText("2026-07-01")).toBeVisible();
  await page.getByRole("button", { name: "区域の詳細に戻る" }).click();
  await expect(page.getByRole("heading", { name: "A県A市" })).toBeVisible();
  await expect(page.getByText("地点の詳細")).toHaveCount(0);
});

test("圏外A→B→C→補完駅T→全国復帰", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
  await muniButton(page, "A県A市").click();
  await expect(page.getByText("30,000 円/㎡").first()).toBeVisible();
  await muniButton(page, "B県B市").click();
  await expect(page.getByRole("heading", { name: "B県B市" })).toBeVisible();
  await expect(page.getByText("90,000 円/㎡").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /A市南3丁目/ })).toHaveCount(0);
  await muniButton(page, "C県C市").click();
  await expect(page.getByRole("heading", { name: "C県C市" })).toBeVisible();
  await expect(page.getByText("駅圏外の住宅地データなし").first()).toBeVisible();
  await expect(page.getByText("0円/㎡")).toHaveCount(0);
  await page.getByRole("button", { name: "駅", exact: true }).click();
  await stationButton(page, 2, "T").click();
  await expect(page.getByRole("heading", { name: "T駅" })).toBeVisible();
  await expect(page.getByText("参考中央値", { exact: true })).toBeVisible();
  await expect(page.getByText("110,000 円/㎡").first()).toBeVisible();
  await expect(page.getByText("公示・基準地なし・取引3件")).toBeVisible();
  await expect(page.getByText("公示・基準地のみ: なし")).toBeVisible();
  await expect(page.getByText(/直近3年（2026年第2四半期まで）/)).toBeVisible();
  await expect(page.getByText("住宅地データなし")).toHaveCount(0);
  await page.getByRole("button", { name: "全国に戻る" }).click();
  await expect(page.getByRole("heading", { name: "T駅" })).toHaveCount(0);
  await expect(page.getByLabel("駅名で絞り込み")).toHaveValue("");
});

test("地点データ失敗時に再試行できる", async ({ page }) => {
  let calls = 0;
  await page.unroute("**/data/2026/points.geojson*");
  await page.route("**/data/2026/points.geojson*", async (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ status: 500, body: "error" });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await stationButton(page, 1, "S").click();
  const alert = page.getByRole("alert").filter({ hasText: "地点データの読み込みに失敗しました。" });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "再試行" }).click();
  await expect(page.getByRole("button", { name: /A市中央1丁目/ })).toBeVisible();
});

test("遅延した地点応答が古い選択を上書きしない", async ({ page }) => {
  let resolvePoints: ((body: string) => void) | null = null;
  await page.unroute("**/data/2026/points.geojson*");
  await page.route("**/data/2026/points.geojson*", async (route) => {
    if (!resolvePoints) {
      await new Promise<void>((resolve) => {
        resolvePoints = (body: string) => {
          void route.fulfill({ status: 200, contentType: "application/json", body }).then(resolve);
        };
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await stationButton(page, 1, "S").click();
  await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
  await muniButton(page, "B県B市").click();
  await expect(page.getByRole("heading", { name: "B県B市" })).toBeVisible();
  resolvePoints?.(JSON.stringify(points));
  await expect(page.getByRole("heading", { name: "B県B市" })).toBeVisible();
  await expect(page.getByRole("button", { name: /B市南5丁目/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /A市中央1丁目/ })).toHaveCount(0);
});

test("旧バージョンのデータはエラーになり再取得で復旧する", async ({ page }) => {
  await page.route(
    overviewPath,
    (route) => route.fulfill({ json: { ...areas, schemaVersion: 7 } }),
    { times: 1 },
  );
  await page.goto("/");
  const alert = page.getByRole("alert").filter({ hasText: "区域データの読み込みに失敗しました。" });
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "再試行" }).click();
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await expect(stationButton(page, 1, "S")).toBeVisible();
});

for (const viewport of [
  { name: "1440", width: 1440, height: 900 },
  { name: "768", width: 768, height: 1024 },
  { name: "390", width: 390, height: 844 },
]) {
  test(`横スクロールが出ない (${viewport.name}px)`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/");
    await page.getByRole("button", { name: "駅・市区町村" }).click();
    await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
    await muniButton(page, "A県A市").click();
    const overflow = await page.evaluate(() => {
      const el = document.documentElement;
      return el.scrollWidth - el.clientWidth > 1;
    });
    expect(overflow).toBe(false);
  });
}

test("スマホで区域を選ぶと詳細が開き、Escapeで地図に戻っても選択を保つ", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const open = page.getByRole("button", { name: "駅・市区町村" });
  await open.click();
  await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
  await muniButton(page, "A県A市").click();
  const heading = page.getByRole("heading", { name: "A県A市" });
  await expect(heading).toBeInViewport();
  await expect(page.locator(".panel-backdrop")).toHaveCount(0);
  const detail = await page.getByRole("region", { name: "区域の詳細" }).boundingBox();
  expect(detail!.y).toBeGreaterThan(844 / 2);
  expect(detail!.y + detail!.height).toBeCloseTo(844, 0);
  const map = page.getByRole("application");
  await expect(map).toBeInViewport();
  const box = (await map.boundingBox())!;
  expect(box.y + box.height).toBeCloseTo(detail!.y, 0);
  await page.keyboard.press("Escape");
  await expect(heading).toBeHidden();
  await open.click();
  await expect(heading).toBeVisible();
});

test("80件を超える自治体でも最安の地点まで選択できる", async ({ page }) => {
  const many = Array.from({ length: 81 }, (_, i) =>
    point("L01:m" + i, "00001", "A市住宅地" + i, 30040 - i, "L01", "outside:00001", [139.75, 35.2]),
  );
  const a = areas.features[2];
  await stubAreas(page, {
    ...areas,
    features: [
      {
        ...a,
        properties: { ...a.properties, count: 81, l01Count: 81, l02Count: 0, displayCount: 81 },
      },
    ],
  });
  await page.route("**/data/2026/points.geojson*", (route) =>
    route.fulfill({ json: { ...points, features: many } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "市区町村（駅圏外）" }).click();
  await muniButton(page, "A県A市").click();
  await expect(page.locator(".point-item")).toHaveCount(81);
  await page.getByRole("button", { name: /A市住宅地80/ }).click();
  await expect(page.locator(".point-detail-price")).toHaveText("29,960 円/㎡");
});

for (const touch of [false, true]) {
  test.describe(touch ? "スマホ" : "PC", () => {
    test.use({ hasTouch: touch });
    test("全国表示で地図の圏外面を選ぶと画面下部に詳細が出る", async ({ page }) => {
      if (touch) await page.setViewportSize({ width: 390, height: 844 });
      const a = areas.features[2];
      await stubAreas(page, { ...areas, features: [{ ...a, geometry: rect(110, 15, 160, 55) }] });
      await page.route("**/data/2026/points.geojson*", (route) =>
        route.fulfill({
          json: {
            ...points,
            features: points.features.filter((p) => p.properties.areaId === "outside:00001"),
          },
        }),
      );
      await page.goto("/");
      const canvas = page.locator(".maplibregl-canvas");
      await expect(async () => {
        if (touch) await canvas.tap({ timeout: 1500 });
        else await canvas.click({ timeout: 1500 });
        await expect(page.getByRole("heading", { name: "A県A市" })).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 8000 });
      const detail = page.getByRole("region", { name: "区域の詳細" });
      await expect(detail.getByRole("button", { name: /A市南4丁目/ })).toBeVisible();
      await expect(page).toHaveURL("/");
      await expect(page.locator(".panel-backdrop")).toHaveCount(0);
      const box = (await detail.boundingBox())!;
      expect(box.y).toBeGreaterThan(page.viewportSize()!.height / 2);
      expect(box.y + box.height).toBeCloseTo(page.viewportSize()!.height, 0);
    });
  });
}
test("区域の内訳と合わない地点データを部分表示せず再試行できる", async ({ page }) => {
  await page.route(
    "**/data/2026/points.geojson*",
    (route) =>
      route.fulfill({
        json: { ...points, features: points.features.slice(1) },
      }),
    { times: 1 },
  );
  await page.goto("/");
  await stationButton(page, 1, "S").click();
  const alert = page.getByRole("alert").filter({ hasText: "地点データの読み込みに失敗しました。" });
  await expect(alert).toBeVisible();
  await expect(page.locator(".point-item")).toHaveCount(0);
  await alert.getByRole("button", { name: "再試行" }).click();
  await expect(page.locator(".point-item")).toHaveCount(3);
});

test("駅圏の境界のすぐ外側はクリックした自治体を選ぶ", async ({ page }) => {
  // Put the boundary on the initial map's central meridian.
  const features = [
    { ...areas.features[2], geometry: rect(110, 15, 137.7, 55) },
    { ...areas.features[0], geometry: rect(137.7, 15, 160, 55) },
    ...areas.features.slice(3),
  ];
  await stubAreas(page, { ...areas, features });
  await page.goto("/");
  const canvas = page.locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const click = (dx: number) =>
    canvas.click({ position: { x: box.width / 2 + dx, y: box.height / 2 } });
  await expect(async () => {
    await click(20);
    await expect(page.getByRole("heading", { name: "S駅" })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 8000 });
  await click(-2);
  await expect(page.getByRole("heading", { name: "A県A市" })).toBeVisible();
});

test("駅Sの広域駅圏へ一覧と詳細から切り替え、地点詳細から戻る", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅・市区町村" }).click();
  await page.getByLabel("駅名で絞り込み").fill("S");
  await page.getByRole("button", { name: "S駅 15分超〜60分", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "S駅（広域駅圏）" })).toBeVisible();
  await expect(page.getByText("広域駅圏の住宅地中央値")).toBeVisible();
  await expect(page.getByText("50,000 円/㎡").first()).toBeVisible();
  await page.getByRole("button", { name: /A市広域7丁目/ }).click();
  await expect(page.getByText("地点の詳細")).toBeVisible();
  await page.getByRole("button", { name: "区域の詳細に戻る" }).click();
  await expect(page.getByRole("heading", { name: "S駅（広域駅圏）" })).toBeVisible();
  await page.getByRole("button", { name: "S駅 15分以内", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "S駅", exact: true })).toBeVisible();
});

test("駅の一覧を段階的に表示し、未表示の駅も駅名で検索できる", async ({ page }) => {
  const features = Array.from({ length: 101 }, (_, index) => {
    const stationId = String(index + 1).padStart(6, "0");
    return {
      ...areas.features[0],
      properties: {
        ...areas.features[0].properties,
        areaId: `station:${stationId}`,
        stationId,
        stationName: `テスト${index + 1}`,
        rank: index + 1,
      },
    };
  });
  await stubAreas(page, { ...areas, features });
  await page.goto("/");
  await expect(page.locator(".area-list-count")).toContainText("101件");
  const rows = page.locator(".area-item");
  const initial = await rows.count();
  expect(initial).toBeGreaterThan(0);
  expect(initial).toBeLessThan(features.length);
  await page.locator(".area-results").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect.poll(() => rows.count()).toBeGreaterThan(initial);
  const input = page.getByLabel("駅名で絞り込み");
  await input.fill("テスト１０１駅");
  await expect(rows).toHaveCount(1);
  await expect(stationButton(page, 101, "テスト101")).toBeInViewport();
  await input.fill("該当なし");
  await expect(page.getByText("該当する駅がありません。")).toBeVisible();
  await input.clear();
  await expect(rows).toHaveCount(initial);
  await expect(stationButton(page, 1, "テスト1")).toBeInViewport();
});

async function zoomIn(page: Page, steps: number) {
  const button = page.locator(".maplibregl-ctrl-zoom-in");
  for (let i = 0; i < steps; i++) await button.click();
}

// 地図参照はテスト内だけに限定し、ズーム値と描画完了を観測する（計画17）。
async function waitMapIdle(page: Page) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".map-canvas") as unknown as Record<string, unknown> | null;
      const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber"));
      if (!el || !key) return false;
      type Fiber = { memoizedState: unknown; return: Fiber | null };
      type Hook = { memoizedState: unknown; next: Hook | null };
      let fiber = el[key] as Fiber | null;
      while (fiber) {
        let hook = fiber.memoizedState as Hook | null;
        while (hook) {
          const v = hook.memoizedState as { current?: unknown } | null;
          const candidate = (v && typeof v === "object" && "current" in v ? v.current : v) as {
            loaded?: unknown;
            isMoving?: unknown;
          } | null;
          if (
            candidate &&
            typeof candidate.loaded === "function" &&
            typeof candidate.isMoving === "function"
          )
            return (
              (candidate.loaded as () => boolean)() && !(candidate.isMoving as () => boolean)()
            );
          hook = hook.next;
        }
        fiber = fiber.return;
      }
      return false;
    },
    undefined,
    { timeout: 30_000 },
  );
}

async function mapZoom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector(".map-canvas") as unknown as Record<string, unknown> | null;
    const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber"));
    if (!el || !key) return -1;
    type Fiber = { memoizedState: unknown; return: Fiber | null };
    type Hook = { memoizedState: unknown; next: Hook | null };
    let fiber = el[key] as Fiber | null;
    while (fiber) {
      let hook = fiber.memoizedState as Hook | null;
      while (hook) {
        const v = hook.memoizedState as { current?: unknown } | null;
        const candidate = (v && typeof v === "object" && "current" in v ? v.current : v) as {
          getZoom?: unknown;
        } | null;
        if (candidate && typeof candidate.getZoom === "function")
          return (candidate.getZoom as () => number)();
        hook = hook.next;
      }
      fiber = fiber.return;
    }
    return -1;
  });
}

test("本番の圧縮データで一覧を表示し、地点は選択まで取得しない", async ({ page }) => {
  await page.unroute(overviewPath);
  await page.unroute(detailPath);
  await page.unroute("**/data/2026/points.geojson*");
  const requests: string[] = [];
  const headers = new Map<string, Record<string, string>>();
  page.on("response", (r) => headers.set(new URL(r.url()).pathname, r.headers()));
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/data/")) requests.push(path);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".area-item").first()).toBeVisible();
  await expect
    .poll(() => [...requests].sort())
    .toEqual(["/data/2026/area-overview.geojson.br", "/data/2026/railway-overview.geojson.br"]);
  await page.locator(".area-band-btn").filter({ hasText: "池袋" }).first().click();
  await expect(page.locator(".point-item").first()).toBeVisible();
  expect(requests.some((path) => path.includes("area-detail-"))).toBe(false);
  await zoomIn(page, 3);
  await expect.poll(() => requests).toContain("/data/2026/area-detail-139-35.geojson.br");
  await expect(page.getByText("区域の境界を読み込んでいます…")).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "境界" })).toHaveCount(0);
  expect(requests.filter((p) => p.includes("railway"))).toHaveLength(1);
  expect(requests.filter((p) => p.includes("/points."))).toHaveLength(1);
  for (const file of ["points", "area-overview", "railway-overview"]) {
    const path = "/data/2026/" + file + ".geojson.br";
    await expect.poll(() => headers.get(path)?.["content-encoding"]).toBe("br");
    expect(headers.get(path)?.["content-type"]).toContain("application/geo+json");
  }
  expect(requests).not.toContain("/data/2026/areas.geojson.br");
  expect(requests).not.toContain("/data/2026/area-detail-135-34.geojson.br");
  expect(requests.filter((p) => p.includes("area-detail-139-35"))).toHaveLength(1);
});

test("境界の取得に失敗しても一覧と詳細を使え、再試行後は同じ地域を再取得しない", async ({
  page,
}) => {
  const path = "**/data/2026/area-detail-139-35.geojson*";
  let requests = 0;
  let offline = true;
  await page.route(path, (route) => {
    requests++;
    return offline ? route.fulfill({ status: 503 }) : route.fallback();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(stationButton(page, 1, "S")).toBeVisible();
  expect(requests).toBe(0);
  await stationButton(page, 1, "S").click();
  await expect(page.locator(".point-item")).toHaveCount(3);
  expect(requests).toBe(0);
  await zoomIn(page, 7);
  const alert = page.getByRole("alert").filter({ hasText: "簡略表示" });
  await expect(alert).toBeVisible();
  await expect(page.getByRole("heading", { name: "S駅", exact: true })).toBeVisible();
  await expect(page.locator(".point-item")).toHaveCount(3);
  const failedRequests = requests;
  expect(failedRequests).toBeGreaterThanOrEqual(2);
  offline = false;
  await alert.getByRole("button", { name: "再試行" }).click();
  await expect.poll(() => requests).toBe(failedRequests + 1);
  await expect(page.getByText("区域の境界を読み込んでいます…")).toBeHidden();
  await expect(alert).toBeHidden();
  await page.getByRole("button", { name: "S駅 15分超〜60分", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "S駅（広域駅圏）" })).toBeVisible();
  expect(requests).toBe(failedRequests + 1);
});

test("選択せずに拡大しても表示範囲の境界に更新され、地図から選べる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const station = { ...areas.features[1], geometry: rect(136, 37, 139, 40) };
  await stubAreas(page, { ...areas, features: [station] });
  // Only the detailed geometry includes the center of the map.
  await page.route(overviewPath, (route) =>
    route.fulfill({
      json: {
        ...areas,
        features: [{ ...station, bbox: [136, 37, 139, 40], geometry: rect(136, 37, 136.1, 37.1) }],
      },
    }),
  );
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("area-detail-")) requests.push(new URL(request.url()).pathname);
  });
  await page.goto("/");
  await expect(stationButton(page, 2, "T")).toBeVisible();
  await zoomIn(page, 9);
  expect(requests).toEqual([]);
  await zoomIn(page, 3);
  await expect.poll(() => requests).toEqual(["/data/2026/area-detail-137-38.geojson.br"]);
  const canvas = page.locator(".maplibregl-canvas");
  await expect(async () => {
    await canvas.click();
    await expect(page.getByRole("heading", { name: "T駅", exact: true })).toBeVisible({
      timeout: 500,
    });
  }).toPass({ timeout: 8000 });
  expect(requests).toHaveLength(1);
});

test("鉄道が失敗しても区域を選択でき再試行できる", async ({ page }) => {
  let attempts = 0;
  await page.route("**/railway-overview.geojson*", (route) =>
    ++attempts === 1 ? route.fulfill({ status: 404 }) : route.continue(),
  );
  await page.goto("/");
  const alert = page.getByRole("alert").filter({ hasText: "鉄道路線" });
  await expect(alert).toBeVisible();
  await page.locator(".area-band-btn").first().click();
  await expect(page.getByLabel("区域の詳細")).toBeVisible();
  await alert.getByRole("button").click();
  await expect.poll(() => attempts).toBe(2);
  await expect(alert).toBeHidden();
  await expect(page.getByLabel("区域の詳細")).toBeVisible();
});

test("実データで新石切を選択でき、神奈川のセンター南は除外される", async ({ page }, info) => {
  await page.unroute(overviewPath);
  await page.unroute(detailPath);
  await page.unroute("**/data/2026/points.geojson*");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const search = page.getByLabel("駅名で絞り込み");
  await expect(page.locator(".area-item").first()).toBeVisible();
  await search.fill("センター南");
  await expect(page.locator(".area-item")).toHaveCount(0);
  await search.fill("新石切");
  const detail = page.waitForResponse(/area-detail-135-34/);
  await stationButton(page, 0, "新石切").click();
  await expect(page.getByRole("heading", { name: "新石切駅" })).toBeVisible();
  // 計画17: tolerance 0 では初期描画が重く、選択の fitBounds 確定前に拡大すると
  // 拡大操作が打ち消されるため、読み込み完了を待ってから拡大する。
  // この待ちで初期描画中の操作タイミング退行は検知できないため、性能は別途実測する
  // （実アプリ初期表示の中央値 4373ms→5146ms、検証16の描画中央値も増加）。
  await waitMapIdle(page);
  // 詳細切替の z14 に到達するまで、各拡大の完了（ズーム値）を観測してから次を押す。
  for (let i = 0; i < 6 && (await mapZoom(page)) < 14; i++) {
    const before = await mapZoom(page);
    await page.locator(".maplibregl-ctrl-zoom-in").click();
    await expect.poll(() => mapZoom(page), { timeout: 15_000 }).toBeGreaterThan(before + 0.95);
  }
  await expect.poll(() => mapZoom(page)).toBeGreaterThanOrEqual(14);
  await detail;
  await expect(page.locator(".point-item").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("区域の境界を読み込んでいます…")).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("station.png") });
});

test("実データで計画12の追加駅・例外駅が検索でき、除外駅は出ない", async ({ page }) => {
  await page.unroute(overviewPath);
  await page.unroute(detailPath);
  await page.unroute("**/data/2026/points.geojson*");
  await page.goto("/");
  const search = page.getByLabel("駅名で絞り込み");
  await expect(page.locator(".area-item").first()).toBeVisible();
  for (const name of [
    "東北福祉大前",
    "興津",
    "千林",
    "安針塚",
    "新松田",
    "開成",
    "栢山",
    "日吉",
    "近鉄四日市",
    "友部",
  ]) {
    await search.fill(name);
    await expect(stationButton(page, 0, name)).toBeVisible();
  }
  await search.fill("松田");
  await expect(stationButton(page, 0, "松田")).toBeVisible();
  await expect(stationButton(page, 0, "新松田")).toBeVisible();
  await search.fill("印旛日本医大");
  await expect(page.locator(".area-item")).toHaveCount(1);
  for (const name of ["高畑", "あすなろう四日市", "南宮崎"]) {
    await search.fill(name);
    await expect(page.locator(".area-item")).toHaveCount(0);
  }
  await search.fill("東北福祉大前");
  await stationButton(page, 0, "東北福祉大前").click();
  await expect(page.getByRole("heading", { name: "東北福祉大前駅" })).toBeVisible();
});

test("海上の駅圏は選択できず、陸上だけ選べる", async ({ page }) => {
  const station = {
    ...areas.features[1],
    geometry: rect(120, 20, 155, 52),
    fullResolution: true,
    coastalDisplay: { fill: rect(120, 20, 137, 52), outline: null },
  };
  await stubAreas(page, { ...areas, features: [station] });
  await page.goto("/");
  const canvas = page.locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  const heading = page.getByRole("heading", { name: "T駅", exact: true });
  await expect(async () => {
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: box.width / 2 - 90, y: box.height / 2 } });
    await expect(heading).toBeVisible({ timeout: 600 });
  }).toPass({ timeout: 8000 });
  await canvas.click();
  await expect(heading).toBeHidden();
});

test("実データで栄町と流山おおたかの森の統合先を表示し、地点から元の駅へ戻れる", async ({
  page,
}) => {
  await page.unroute(overviewPath);
  await page.unroute(detailPath);
  await page.unroute("**/data/2026/points.geojson*");
  await page.goto("/");
  const search = page.getByLabel("駅名で絞り込み");
  await expect(page.locator(".area-item").first()).toBeVisible();
  await search.fill("栄町");
  const button = stationButton(page, 0, "栄町").filter({ hasText: "統合" });
  await expect(button).toContainText("統合・1件");
  await button.click();
  const detail = page.locator(".detail-card");
  await expect(detail).toContainText("栄駅の徒歩15分圏に統合");
  await detail.locator(".point-item").click();
  await detail.getByRole("button", { name: "区域の詳細に戻る" }).click();
  await expect(detail.getByRole("heading", { name: "栄町駅", exact: true })).toBeVisible();
  await search.fill("流山おおたかの森");
  await page
    .locator(".area-list")
    .getByRole("button", { name: "流山おおたかの森駅 15分超〜60分", exact: true })
    .filter({ hasText: "統合" })
    .click();
  await expect(detail).toContainText("初石駅の広域駅圏に統合");
  await expect(detail.locator(".point-item").first()).toBeVisible();
});

test("駅圏外一覧で全域統合済みの千種区・中村区・北区を除き、地点のある昭和区を残す", async ({
  page,
}) => {
  await page.unroute(overviewPath);
  await page.unroute(detailPath);
  await page.unroute("**/data/2026/points.geojson*");
  await page.goto("/");
  await expect(page.locator(".area-item").first()).toBeVisible();
  await page.getByRole("button", { name: "市区町村（駅圏外）", exact: true }).click();
  await page.getByLabel("市区町村名で絞り込み").fill("名古屋市");
  await expect(muniButton(page, "愛知県名古屋市昭和区")).toBeVisible();
  await expect(muniButton(page, "愛知県名古屋市千種区")).toHaveCount(0);
  await expect(muniButton(page, "愛知県名古屋市中村区")).toHaveCount(0);
  await expect(muniButton(page, "愛知県名古屋市北区")).toHaveCount(0);
});
