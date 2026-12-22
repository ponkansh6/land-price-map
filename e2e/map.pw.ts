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
  schemaVersion: 4,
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
      kind: areaId.startsWith("station:") ? "station" : "outside",
      areaId,
      ...(areaId.startsWith("station:") ? { stationId: "000001", stationName: "S" } : {}),
    },
  };
}
const points = {
  type: "FeatureCollection",
  schemaVersion: 4,
  features: [
    point("L01:p1", "00001", "A市中央1丁目", 100000, "L01", "station:000001", [139.75, 35.7]),
    point("L02:p2", "00002", "B市駅前2丁目", 300000, "L02", "station:000001", [139.8, 35.72]),
    point("L01:p6", "00003", "C市北6丁目", 200000, "L01", "station:000001", [139.7, 35.68]),
    point("L01:p3", "00001", "A市南3丁目", 20000, "L01", "outside:00001", [139.75, 35.2]),
    point("L02:p4", "00001", "A市南4丁目", 40000, "L02", "outside:00001", [139.8, 35.22]),
    point("L02:p5", "00002", "B市南5丁目", 90000, "L02", "outside:00002", [140.25, 35.2]),
  ],
};

const TRANSPARENT_PNG = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
const stationButton = (page: Page, rank: number, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${rank}\\s*${name}`) });
const muniButton = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) });

async function stub(page: Page) {
  await page.route("**/data/2026/areas.geojson*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(areas) }),
  );
  await page.route("**/data/2026/points.geojson*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(points) }),
  );
  await page.route("**/cyberjapandata.gsi.go.jp/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: TRANSPARENT_PNG }),
  );
}
test.beforeEach(async ({ page }) => {
  await stub(page);
});

test("初期表示で凡例と一覧入口が見える", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "地価マップ" })).toBeVisible();
  await expect(page.getByText("駅圏・駅圏外の住宅地中央値", { exact: true })).toBeVisible();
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

test("圏外A→B→C→空駅T→全国復帰", async ({ page }) => {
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
  await expect(page.getByText("住宅地データなし").first()).toBeVisible();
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

test("v3データはエラーになり再取得で復旧する", async ({ page }) => {
  let calls = 0;
  await page.unroute("**/data/2026/areas.geojson*");
  await page.route("**/data/2026/areas.geojson*", async (route) => {
    calls += 1;
    const body = calls === 1 ? { ...areas, schemaVersion: 3 } : areas;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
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
