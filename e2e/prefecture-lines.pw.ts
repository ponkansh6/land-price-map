import { expect, test, type Page } from "@playwright/test";

// 計画18: 駅圏内で途切れる都道府県境を控えめに補う。
// 候補点は計画書第2節の実データ検査候補。地図参照はテスト内に限定する。

test.use({
  viewport: { width: 1100, height: 700 },
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

const CASES = [
  {
    name: "町田",
    areaId: "station:004387",
    heading: "町田駅",
    center: [139.445, 35.54] as [number, number],
    point: [139.4369, 35.54575] as [number, number],
    detail: "area-detail-139-35.geojson.br",
  },
  {
    name: "山崎",
    areaId: "station:006329",
    heading: "山崎駅",
    center: [135.677, 34.895] as [number, number],
    point: [135.6769, 34.89525] as [number, number],
    detail: "area-detail-135-34.geojson.br",
  },
];

async function captureMap(page: Page) {
  await page.goto("/");
  await expect(page.locator(".map-canvas canvas")).toBeVisible();
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".map-canvas") as unknown as Record<string, unknown> | null;
      if (!el) return false;
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
      if (!key) return false;
      type Fiber = { memoizedState: unknown; return: Fiber | null };
      type Hook = { memoizedState: unknown; next: Hook | null };
      const isMap = (v: unknown): boolean =>
        !!v &&
        typeof v === "object" &&
        typeof (v as { jumpTo?: unknown }).jumpTo === "function" &&
        typeof (v as { queryRenderedFeatures?: unknown }).queryRenderedFeatures === "function" &&
        typeof (v as { getCanvas?: unknown }).getCanvas === "function";
      let fiber = el[key] as Fiber | null;
      while (fiber) {
        let hook = fiber.memoizedState as Hook | null;
        while (hook) {
          const v = hook.memoizedState as { current?: unknown } | null;
          const candidate = v && typeof v === "object" && "current" in v ? v.current : v;
          if (isMap(candidate)) {
            (window as unknown as Record<string, unknown>).__plan18Map = candidate;
            return true;
          }
          hook = hook.next;
        }
        fiber = fiber.return;
      }
      return false;
    },
    undefined,
    { timeout: 30_000 },
  );
  await waitIdle(page);
}

async function waitIdle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const map = (window as unknown as Record<string, any>).__plan18Map;
        const timer = setTimeout(() => reject(new Error("map idle timeout")), 30_000);
        const done = () => {
          clearTimeout(timer);
          resolve();
        };
        if (map.loaded() && map.isSourceLoaded("areas") && !map.isMoving()) {
          map.once("render", done);
          map.triggerRepaint();
        } else {
          map.once("idle", done);
        }
      }),
  );
}

async function jump(page: Page, center: [number, number], zoom: number, detail?: string) {
  const detailWait =
    zoom >= 14 && detail
      ? page.waitForResponse((r) => r.url().includes(detail), { timeout: 15_000 }).catch(() => null)
      : null;
  await page.evaluate(
    ([c, z]) => {
      const map = (window as unknown as Record<string, any>).__plan18Map;
      map.jumpTo({ center: c, zoom: z, bearing: 0, pitch: 0 });
    },
    [center, zoom] as const,
  );
  if (detailWait) {
    const response = await detailWait;
    if (response) expect(response.ok()).toBe(true);
  }
  await waitIdle(page);
}

async function lineHit(page: Page, point: [number, number]) {
  return page.evaluate((p) => {
    const map = (window as unknown as Record<string, any>).__plan18Map;
    const projected = map.project(p);
    const features = map.queryRenderedFeatures(
      [
        [projected.x - 3, projected.y - 3],
        [projected.x + 3, projected.y + 3],
      ],
      { layers: ["zone-prefecture-outline"] },
    ) as Array<{ id?: string; properties?: Record<string, unknown> }>;
    return features.map((f) => ({ id: String(f.id), kind: f.properties?.kind }));
  }, point);
}

for (const c of CASES) {
  test(`${c.name} z12.5とz14で駅圏内の県境が描かれ、線上クリックで同じ駅が開く`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await captureMap(page);
    for (const zoom of [12.5, 14, 13.99, 14]) {
      await jump(page, c.center, zoom, c.detail);
      await expect
        .poll(async () => (await lineHit(page, c.point)).length, {
          message: `${c.name} z${zoom} 補線ヒット`,
          timeout: 15_000,
        })
        .toBeGreaterThan(0);
      const hits = await lineHit(page, c.point);
      expect(hits.every((h) => h.kind === "zone-prefecture")).toBe(true);
    }
    const clickPoint = await page.evaluate((point) => {
      const map = (window as unknown as Record<string, any>).__plan18Map;
      const p = map.project(point);
      const rect = (map.getCanvas() as HTMLCanvasElement).getBoundingClientRect();
      return { x: rect.left + p.x, y: rect.top + p.y };
    }, c.point);
    await page.mouse.click(clickPoint.x, clickPoint.y);
    await expect(page.getByRole("heading", { name: c.heading, exact: true })).toBeVisible();
    await expect(page.locator(".detail-card")).toContainText("円/㎡");
  });
}

test("補線の表示・非表示で県境上の画素だけが変わる", async ({ page }) => {
  test.setTimeout(180_000);
  const c = CASES[0];
  await captureMap(page);
  await jump(page, c.center, 14, c.detail);
  await expect.poll(async () => (await lineHit(page, c.point)).length).toBeGreaterThan(0);
  const diff = await page.evaluate(async (point) => {
    const map = (window as unknown as Record<string, any>).__plan18Map;
    async function pixels() {
      return new Promise<{ data: Uint8ClampedArray; width: number; height: number }>(
        (resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("render timeout")), 15_000);
          map.once("render", () => {
            clearTimeout(timer);
            const src = map.getCanvas() as HTMLCanvasElement;
            const copy = document.createElement("canvas");
            copy.width = src.width;
            copy.height = src.height;
            const ctx = copy.getContext("2d")!;
            ctx.drawImage(src, 0, 0);
            resolve({
              data: ctx.getImageData(0, 0, src.width, src.height).data,
              width: src.width,
              height: src.height,
            });
          });
          map.triggerRepaint();
        },
      );
    }
    const shown = await pixels();
    const layers = ["zone-prefecture-outline-halo", "zone-prefecture-outline"];
    for (const id of layers) map.setLayoutProperty(id, "visibility", "none");
    let hidden;
    try {
      hidden = await pixels();
    } finally {
      for (const id of layers) map.setLayoutProperty(id, "visibility", "visible");
      map.triggerRepaint();
    }
    const p = map.project(point);
    const scale = shown.width / (map.getCanvas() as HTMLCanvasElement).clientWidth;
    const cx = Math.round(p.x * scale);
    const cy = Math.round(p.y * scale);
    function maxDiff(x0: number, y0: number, radius: number) {
      let max = 0;
      for (let y = y0 - radius; y <= y0 + radius; y++)
        for (let x = x0 - radius; x <= x0 + radius; x++) {
          if (x < 0 || y < 0 || x >= shown.width || y >= shown.height) continue;
          const i = (y * shown.width + x) * 4;
          for (let ch = 0; ch < 3; ch++)
            max = Math.max(max, Math.abs(shown.data[i + ch] - hidden.data[i + ch]));
        }
      return max;
    }
    return { onLine: maxDiff(cx, cy, 3), away: maxDiff(cx, cy - 60, 3) };
  }, c.point);
  expect(diff.onLine, `県境上画素差 ${diff.onLine}`).toBeGreaterThan(10);
  expect(diff.away, `県境から離れた画素差 ${diff.away}`).toBeLessThanOrEqual(2);
});
