import { expect, test } from "@playwright/test";

const areas = {
  type: "FeatureCollection",
  schemaVersion: 3,
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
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
        stationId: "000001",
        stationName: "A",
        rank: 1,
        passengersPerDay: 100000,
        passengerYear: 2024,
        centerLon: 139.75,
        centerLat: 35.7,
        median: 230000,
        count: 2,
        l01Count: 1,
        l02Count: 1,
      },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [140.1, 35.5],
            [140.6, 35.5],
            [140.6, 35.9],
            [140.1, 35.9],
            [140.1, 35.5],
          ],
        ],
      },
      properties: {
        stationId: "000002",
        stationName: "B",
        rank: 2,
        passengersPerDay: 50000,
        passengerYear: 2024,
        centerLon: 140.35,
        centerLat: 35.7,
        median: 120000,
        count: 1,
        l01Count: 1,
        l02Count: 0,
      },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [140.7, 35.5],
            [141.2, 35.5],
            [141.2, 35.9],
            [140.7, 35.9],
            [140.7, 35.5],
          ],
        ],
      },
      properties: {
        stationId: "000003",
        stationName: "空",
        rank: 3,
        passengersPerDay: 1000,
        passengerYear: 2024,
        centerLon: 140.95,
        centerLat: 35.7,
        median: null,
        count: 0,
        l01Count: 0,
        l02Count: 0,
      },
    },
  ],
};

const points = {
  type: "FeatureCollection",
  schemaVersion: 3,
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [139.75, 35.7] },
      properties: {
        id: "L01:01101-000-001",
        code: "01101",
        address: "A市中央1丁目",
        price: 459000,
        source: "L01",
        valuationDate: "2026-01-01",
        stationId: "000001",
        stationName: "A",
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [139.8, 35.72] },
      properties: {
        id: "L02:02201-000-001",
        code: "02201",
        address: "B県C市駅前2丁目",
        price: 120000,
        source: "L02",
        valuationDate: "2026-07-01",
        stationId: "000001",
        stationName: "A",
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [140.35, 35.7] },
      properties: {
        id: "L01:03301-000-001",
        code: "03301",
        address: "D市南3丁目",
        price: 120000,
        source: "L01",
        valuationDate: "2026-01-01",
        stationId: "000002",
        stationName: "B",
      },
    },
  ],
};

const TRANSPARENT_PNG = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

const stationButton = (page: import("@playwright/test").Page, rank: number, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${rank}\\s*${name}`) });

async function stubMapTiles(page: import("@playwright/test").Page) {
  await page.route("**/data/2026/areas.geojson*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(areas),
    });
  });
  await page.route("**/data/2026/points.geojson*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.route("**/cyberjapandata.gsi.go.jp/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: TRANSPARENT_PNG });
  });
}

test.beforeEach(async ({ page }) => {
  await stubMapTiles(page);
});

test("初期表示で凡例と駅一覧が見える", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "地価マップ" })).toBeVisible();
  await expect(page.getByText("駅圏の住宅地中央値", { exact: true })).toBeVisible();
  await expect(page.getByText("100以上")).toBeVisible();
  await expect(page.getByRole("button", { name: "駅一覧" })).toBeVisible();
});

test("検索→選択→基準地詳細→戻る→B選択→全国復帰", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅一覧" }).click();
  await page.getByLabel("駅名で絞り込み").fill("A");
  await expect(stationButton(page, 1, "A")).toBeVisible();
  await expect(stationButton(page, 2, "B")).toHaveCount(0);

  await page.getByLabel("駅名で絞り込み").fill("");
  await stationButton(page, 1, "A").click();
  await expect(page.getByRole("heading", { name: "A駅" })).toBeVisible();
  await expect(page.getByText("230,000 円/㎡").first()).toBeVisible();
  await expect(page.getByText("2件（公示1・基準地1）")).toBeVisible();

  await page.getByRole("button", { name: /B県C市駅前2丁目/ }).click();
  await expect(page.getByText("地点の詳細")).toBeVisible();
  await expect(page.getByText("都道府県地価調査", { exact: true })).toBeVisible();
  await expect(page.getByText("2026-07-01")).toBeVisible();
  await page.getByRole("button", { name: "駅の詳細に戻る" }).click();
  await expect(page.getByText("地点の詳細")).toHaveCount(0);

  await stationButton(page, 2, "B").click();
  await expect(page.getByRole("heading", { name: "B駅" })).toBeVisible();
  await expect(page.getByText("120,000 円/㎡").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "A駅" })).toHaveCount(0);

  await page.getByRole("button", { name: "全国に戻る" }).click();
  await expect(page.getByRole("heading", { name: "B駅" })).toHaveCount(0);
  await expect(page.getByLabel("駅名で絞り込み")).toHaveValue("");
});

test("空駅はデータなしを表示する", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "駅一覧" }).click();
  await stationButton(page, 3, "空").click();
  await expect(page.getByRole("heading", { name: "空駅" })).toBeVisible();
  await expect(page.getByText("住宅地データなし").first()).toBeVisible();
  await expect(page.getByText("0円/㎡")).toHaveCount(0);
});

test("地点データ失敗時に再試行できる", async ({ page }) => {
  let pointsCalls = 0;
  await page.unroute("**/data/2026/points.geojson*");
  await page.route("**/data/2026/points.geojson*", async (route) => {
    pointsCalls += 1;
    if (pointsCalls === 1) {
      await route.fulfill({ status: 500, body: "error" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "駅一覧" }).click();
  await stationButton(page, 1, "A").click();
  const pointsAlert = page
    .getByRole("alert")
    .filter({ hasText: "地点データの読み込みに失敗しました。" });
  await expect(pointsAlert).toBeVisible();
  await pointsAlert.getByRole("button", { name: "再試行" }).click();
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
  await page.getByRole("button", { name: "駅一覧" }).click();
  await stationButton(page, 1, "A").click();
  await stationButton(page, 2, "B").click();
  await expect(page.getByRole("heading", { name: "B駅" })).toBeVisible();
  resolvePoints?.(JSON.stringify(points));
  await expect(page.getByRole("heading", { name: "B駅" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "A駅" })).toHaveCount(0);
});

for (const viewport of [
  { name: "1440", width: 1440, height: 900 },
  { name: "768", width: 768, height: 1024 },
  { name: "390", width: 390, height: 844 },
]) {
  test(`横スクロールが出ない (${viewport.name}px)`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/");
    await page.getByRole("button", { name: "駅一覧" }).click();
    await stationButton(page, 1, "A").click();
    const hasHorizontalOverflow = await page.evaluate(() => {
      const el = document.documentElement;
      return el.scrollWidth - el.clientWidth > 1;
    });
    expect(hasHorizontalOverflow).toBe(false);
  });
}
