import { expect, test } from "@playwright/test";

const areas = {
  type: "FeatureCollection",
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
        code: "01101",
        name: "北海道札幌市中央区",
        median: 230000,
        count: 26,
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
        code: "01102",
        name: "北海道札幌市北区",
        median: null,
        count: 0,
      },
    },
  ],
};

const points = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [139.75, 35.7] },
      properties: {
        id: "01101-000-001",
        code: "01101",
        address: "北海道札幌市中央区大通西28丁目",
        price: 459000,
      },
    },
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [139.8, 35.72] },
      properties: {
        id: "01101-000-002",
        code: "01101",
        address: "北海道札幌市中央区南一条西1丁目",
        price: 1200000,
      },
    },
  ],
};

const TRANSPARENT_PNG = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

test.beforeEach(async ({ page }) => {
  await page.route("**/data/2026/areas.geojson", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(areas),
    });
  });
  await page.route("**/data/2026/points.geojson", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.route("**/cyberjapandata.gsi.go.jp/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: TRANSPARENT_PNG,
    });
  });
});

test("初期表示で凡例と市区町村中央値モードが見える", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "地価マップ" })).toBeVisible();
  await expect(page.getByText("市区町村の中央値", { exact: true })).toBeVisible();
  await expect(page.getByText("100以上")).toBeVisible();
  await expect(page.locator(".legend-unit")).toHaveText("万円/㎡");
  await expect(page.getByText("データなし").first()).toBeVisible();
});

test("地域一覧から選択すると詳細と地点一覧が見える", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await expect(page.getByRole("heading", { name: "市区町村を選ぶ" })).toBeVisible();
  await page.getByRole("button", { name: /中央区/ }).click();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toBeVisible();
  await expect(page.getByText("230,000 円/㎡").first()).toBeVisible();
  await expect(page.getByText("26 件")).toBeVisible();
  await expect(page.getByRole("button", { name: /大通西28丁目/ })).toBeVisible();
  await expect(page.getByText("459,000 円/㎡").first()).toBeVisible();
});

test("全国に戻るで選択が消える", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toBeVisible();
  await page.getByRole("button", { name: "全国に戻る" }).click();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toHaveCount(0);
});

test("Escapeで詳細が閉じる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toHaveCount(0);
});

test("地点データ取得失敗後も中央値の凡例を維持し、再試行できる", async ({ page }) => {
  let attempts = 0;
  await page.route("**/data/2026/points.geojson", async (route) => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 503, body: "unavailable" });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  await expect(page.getByText("公示地点データの読み込みに失敗しました。")).toBeVisible();
  await expect(page.getByText("市区町村の中央値", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "再試行" }).click();
  await expect(page.getByText("公示地点データの読み込みに失敗しました。")).toHaveCount(0);
  await page.getByRole("button", { name: "公示地点へ拡大" }).click();
  await expect(page.getByText("公示地点の価格", { exact: true })).toBeVisible();
});

test("地点の取得中に拡大を指定すると取得後に地点を表示する", async ({ page }) => {
  let release: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/data/2026/points.geojson", async (route) => {
    await waiting;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  await page.getByRole("button", { name: "公示地点へ拡大" }).click();
  release?.();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区大通西28丁目" })).toBeVisible();
  await expect(page.getByText("公示地点の価格", { exact: true })).toBeVisible();
});

test("取得中に全国に戻った場合、後から地点に移動しない", async ({ page }) => {
  let release: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/data/2026/points.geojson", async (route) => {
    await waiting;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(points),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  await page.getByRole("button", { name: "公示地点へ拡大" }).click();
  await page.getByRole("button", { name: "全国に戻る" }).click();
  release?.();
  await expect(page.getByText("市区町村の中央値", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区大通西28丁目" })).toHaveCount(
    0,
  );
});
