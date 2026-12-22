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
        zone: "inside",
        stationId: "01101-a",
        stationName: "中央",
        median: 230000,
        count: 2,
        totalMedian: 230000,
        totalCount: 26,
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
        zone: "outside",
        stationId: null,
        stationName: null,
        median: null,
        count: 0,
        totalMedian: null,
        totalCount: 0,
      },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [139.5, 35.5],
            [140, 35.5],
            [140, 35.9],
            [139.5, 35.9],
            [139.5, 35.5],
          ],
        ],
      },
      properties: {
        code: "01101",
        name: "北海道札幌市中央区",
        zone: "outside",
        stationId: null,
        stationName: null,
        median: 230000,
        count: 24,
        totalMedian: 230000,
        totalCount: 26,
      },
    },
  ],
  municipalOutlines: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "MultiLineString",
          coordinates: [
            [
              [139.5, 35.5],
              [140, 35.5],
              [140, 35.9],
              [139.5, 35.9],
              [139.5, 35.5],
            ],
          ],
        },
        properties: { code: "01101", name: "北海道札幌市中央区" },
      },
      {
        type: "Feature",
        geometry: {
          type: "MultiLineString",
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
        properties: { code: "01102", name: "北海道札幌市北区" },
      },
    ],
  },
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
        zone: "inside",
        stationId: "01101-a",
        stationName: "中央",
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
        zone: "inside",
        stationId: "01101-a",
        stationName: "中央",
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
  await expect(page.getByText("JR駅15分圏別中央値", { exact: true })).toBeVisible();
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
  await expect(page.getByRole("button", { name: /中央駅・1.2km圏/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /JR駅1.2km圏外/ })).toBeVisible();
});

test("市区町村詳細から駅圏と圏外を個別に選べる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();
  const outside = page.getByRole("button", { name: /JR駅1.2km圏外/ });
  await outside.click();
  await expect(outside).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("24 件")).toBeVisible();
  await expect(page.getByRole("button", { name: /中央駅・1.2km圏/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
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
  await expect(page.getByText("JR駅15分圏別中央値", { exact: true })).toBeVisible();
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
  await expect(page.getByText("JR駅15分圏別中央値", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "北海道札幌市中央区大通西28丁目" })).toHaveCount(
    0,
  );
});

test("駅圏の比較欄はPC・タブレット・スマホ幅で横にはみ出さない", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "地域一覧" }).click();
  await page.getByRole("button", { name: /中央区/ }).click();

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name: "北海道札幌市中央区" })).toBeVisible();
    await expect(page.getByRole("button", { name: /中央駅・1.2km圏/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /JR駅1.2km圏外/ })).toBeVisible();
    const horizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(horizontalOverflow).toBe(false);
    const wrappedZoneText = await page.locator(".zone-row span").evaluateAll((spans) =>
      spans
        .filter((span) => {
          const lineHeight = Number.parseFloat(getComputedStyle(span).lineHeight);
          return span.getBoundingClientRect().height > lineHeight * 1.5;
        })
        .map((span) => span.textContent),
    );
    expect(wrappedZoneText, `折り返しが残っています: ${width}px`).toEqual([]);
  }
});
