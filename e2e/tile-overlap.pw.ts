import { expect, test, type Page } from "@playwright/test";

// 計画15: 区域の重なりで価格色が濃くならないことを、本番データの実描画で検査する。
// 標本は付録Aの26点（12画面）。地図参照はテスト内（window.__plan15Map）に限定する。

test.use({
  viewport: { width: 1100, height: 700 },
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

type Sample = {
  center: [number, number];
  zoom: number;
  point: [number, number];
  areaId: string;
  color: string;
};

const SAMPLES: Sample[] = [
  {
    center: [139.75, 35.68],
    zoom: 11,
    point: [139.704509735, 35.631042138],
    areaId: "station:004072",
    color: "#AB4A7B",
  },
  {
    center: [139.75, 35.68],
    zoom: 11,
    point: [139.823299408, 35.689062977],
    areaId: "station:003635",
    color: "#AB4A7B",
  },
  {
    center: [139.75, 35.68],
    zoom: 11,
    point: [139.761501312, 35.691572542],
    areaId: "station:003677",
    color: "#D1DFE1",
  },
  {
    center: [139.75, 35.68],
    zoom: 11,
    point: [139.749828339, 35.729763955],
    areaId: "station:003343",
    color: "#AB4A7B",
  },
  {
    center: [139.75, 35.68],
    zoom: 12.5,
    point: [139.757950582, 35.693851787],
    areaId: "station:003615",
    color: "#AB4A7B",
  },
  {
    center: [139.75, 35.68],
    zoom: 12.5,
    point: [139.731610487, 35.676499702],
    areaId: "station:003728",
    color: "#AB4A7B",
  },
  {
    center: [139.75, 35.68],
    zoom: 14,
    point: [139.740794659, 35.684897621],
    areaId: "station:003671",
    color: "#AB4A7B",
  },
  {
    center: [139.7, 35.73],
    zoom: 11,
    point: [139.758879852, 35.687765485],
    areaId: "station:003766",
    color: "#D1DFE1",
  },
  {
    center: [139.7, 35.73],
    zoom: 11,
    point: [139.823767853, 35.68999625],
    areaId: "station:003635",
    color: "#AB4A7B",
  },
  {
    center: [139.7, 35.73],
    zoom: 11,
    point: [139.748923492, 35.729860649],
    areaId: "station:003343",
    color: "#AB4A7B",
  },
  {
    center: [139.7, 35.73],
    zoom: 11,
    point: [139.786688995, 35.716760564],
    areaId: "station:003460",
    color: "#AB4A7B",
  },
  {
    center: [139.7, 35.73],
    zoom: 12.5,
    point: [139.720574406, 35.724629608],
    areaId: "station:003375",
    color: "#AB4A7B",
  },
  {
    center: [139.62, 35.47],
    zoom: 11,
    point: [139.60128891, 35.495580129],
    areaId: "wide:004495",
    color: "#E18B5F",
  },
  {
    center: [139.62, 35.47],
    zoom: 12.5,
    point: [139.634262494, 35.467874555],
    areaId: "station:004633",
    color: "#AB4A7B",
  },
  {
    center: [139.63, 35.9],
    zoom: 11,
    point: [139.74724472, 35.961854331],
    areaId: "wide:002810",
    color: "#76C5C5",
  },
  {
    center: [139.63, 35.9],
    zoom: 11,
    point: [139.599959259, 35.873436448],
    areaId: "wide:002951",
    color: "#E18B5F",
  },
  {
    center: [139.63, 35.9],
    zoom: 11,
    point: [139.617125397, 35.872601846],
    areaId: "wide:002951",
    color: "#E18B5F",
  },
  {
    center: [139.63, 35.9],
    zoom: 12.5,
    point: [139.636008455, 35.911159126],
    areaId: "wide:002914",
    color: "#D3707B",
  },
  {
    center: [139.63, 35.9],
    zoom: 12.5,
    point: [139.640621006, 35.923741979],
    areaId: "station:002869",
    color: "#E18B5F",
  },
  {
    center: [139.63, 35.9],
    zoom: 12.5,
    point: [139.619743143, 35.896902695],
    areaId: "station:002938",
    color: "#D3707B",
  },
  {
    center: [139.63, 35.9],
    zoom: 12.5,
    point: [139.606876553, 35.922070934],
    areaId: "station:002881",
    color: "#D3707B",
  },
  {
    center: [139.63, 35.9],
    zoom: 14,
    point: [139.619807606, 35.896888631],
    areaId: "station:002938",
    color: "#D3707B",
  },
  {
    center: [140.12, 35.61],
    zoom: 11,
    point: [140.159310455, 35.612930718],
    areaId: "wide:004057",
    color: "#EDE14E",
  },
  {
    center: [140.12, 35.61],
    zoom: 12.5,
    point: [140.103552614, 35.597021973],
    areaId: "station:004201",
    color: "#D3707B",
  },
  {
    center: [140.12, 35.61],
    zoom: 12.5,
    point: [140.087651451, 35.625245258],
    areaId: "wide:004093",
    color: "#E18B5F",
  },
  {
    center: [140.12, 35.61],
    zoom: 12.5,
    point: [140.119817926, 35.590013951],
    areaId: "station:004236",
    color: "#E18B5F",
  },
];

type Measured = {
  areaId: string;
  expectedColor: string;
  actualColor: string;
  hitAreaId: string | null;
  candidates: string[];
};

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
            (window as unknown as Record<string, unknown>).__plan15Map = candidate;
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
        const map = (window as unknown as Record<string, any>).__plan15Map;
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

async function jump(page: Page, center: [number, number], zoom: number) {
  const detailWait =
    zoom >= 14
      ? page
          .waitForResponse((r) => r.url().includes("area-detail-139-35.geojson.br"), {
            timeout: 15_000,
          })
          .catch(() => null)
      : null;
  await page.evaluate(
    ([c, z]) => {
      const map = (window as unknown as Record<string, any>).__plan15Map;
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

async function measure(page: Page, samples: Sample[]): Promise<Measured[]> {
  return page.evaluate(async (list) => {
    const map = (window as unknown as Record<string, any>).__plan15Map;
    const keep = new Set(["background", "outside-fill", "wide-fill", "station-fill"]);
    const layers = map.getStyle().layers as Array<{ id: string }>;
    const hits = list.map((s) => {
      const p = map.project(s.point);
      const features = map.queryRenderedFeatures([p.x, p.y], {
        layers: ["station-fill", "wide-fill", "outside-fill"],
      }) as Array<{ layer: { id: string }; properties: { areaId?: string } }>;
      const priority = ["station-fill", "wide-fill", "outside-fill"];
      const hit = priority
        .map((id) => features.find((f) => f.layer.id === id))
        .find((f) => f?.properties?.areaId);
      return {
        point: p,
        hitAreaId: hit?.properties?.areaId ?? null,
        candidates: features.map((f) => `${f.layer.id}:${f.properties?.areaId ?? "?"}`),
      };
    });
    for (const layer of layers) {
      if (!keep.has(layer.id)) map.setLayoutProperty(layer.id, "visibility", "none");
    }
    try {
      const pixels = await new Promise<Array<[number, number, number, number]>>(
        (resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("render timeout")), 15_000);
          map.once("render", () => {
            clearTimeout(timer);
            const src = map.getCanvas() as HTMLCanvasElement;
            if (src.width === 0 || src.height === 0) {
              reject(new Error("canvas is empty"));
              return;
            }
            const copy = document.createElement("canvas");
            copy.width = src.width;
            copy.height = src.height;
            const ctx = copy.getContext("2d");
            if (!ctx) {
              reject(new Error("2d context unavailable"));
              return;
            }
            ctx.drawImage(src, 0, 0);
            const scaleX = src.width / src.clientWidth;
            const scaleY = src.height / src.clientHeight;
            resolve(
              hits.map(({ point }) => {
                const x = Math.floor(point.x * scaleX);
                const y = Math.floor(point.y * scaleY);
                if (x < 0 || y < 0 || x >= src.width || y >= src.height)
                  throw new Error(`sample out of canvas: ${x},${y}`);
                const d = ctx.getImageData(x, y, 1, 1).data;
                return [d[0], d[1], d[2], d[3]] as [number, number, number, number];
              }),
            );
          });
          map.triggerRepaint();
        },
      );
      return list.map((s, i) => {
        const [r, g, b, a] = pixels[i];
        if (a !== 255) throw new Error(`sample ${s.areaId} is not opaque: alpha=${a}`);
        const hex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();
        return {
          areaId: s.areaId,
          expectedColor: s.color,
          actualColor: `#${hex(r)}${hex(g)}${hex(b)}`,
          hitAreaId: hits[i].hitAreaId,
          candidates: hits[i].candidates,
        };
      });
    } finally {
      for (const layer of layers) {
        if (!keep.has(layer.id)) map.setLayoutProperty(layer.id, "visibility", "visible");
      }
      map.triggerRepaint();
    }
  }, samples);
}

function colorDiff(a: string, b: string): number {
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  return Math.max(Math.abs(ar - br), Math.abs(ag - bg), Math.abs(ab - bb));
}

function screens(samples: Sample[]) {
  const grouped = new Map<string, { center: [number, number]; zoom: number; samples: Sample[] }>();
  for (const s of samples) {
    const key = `${s.center.join(",")}@${s.zoom}`;
    const screen = grouped.get(key) ?? { center: s.center, zoom: s.zoom, samples: [] };
    screen.samples.push(s);
    grouped.set(key, screen);
  }
  return [...grouped.values()];
}

test("市ヶ谷 z14 の標本は一重塗りの色 #AB4A7B で station:003671 が選べる", async ({ page }) => {
  test.setTimeout(120_000);
  const sample = SAMPLES.find((s) => s.areaId === "station:003671")!;
  await captureMap(page);
  await jump(page, sample.center, sample.zoom);
  const [result] = await measure(page, [sample]);
  expect(result.hitAreaId, `候補: ${result.candidates.join(", ")}`).toBe("station:003671");
  expect(
    colorDiff(result.actualColor, "#AB4A7B"),
    `実測 ${result.actualColor} / 期待 #AB4A7B`,
  ).toBeLessThanOrEqual(2);
});

test("付録Aの26点で表示色と区域IDがともに一致する", async ({ page }) => {
  test.setTimeout(180_000);
  await captureMap(page);
  const failures: string[] = [];
  let colorOk = 0;
  let idOk = 0;
  for (const screen of screens(SAMPLES)) {
    await jump(page, screen.center, screen.zoom);
    const results = await measure(page, screen.samples);
    for (const [i, result] of results.entries()) {
      const sample = screen.samples[i];
      const colorMatches = colorDiff(result.actualColor, sample.color) <= 2;
      const idMatches = result.hitAreaId === sample.areaId;
      if (colorMatches) colorOk++;
      if (idMatches) idOk++;
      if (!colorMatches || !idMatches) {
        failures.push(
          `中心 ${screen.center.join(",")} z${screen.zoom} 標本 ${sample.point.join(",")} ` +
            `期待 ${sample.areaId} ${sample.color} / 実測 ${result.hitAreaId} ${result.actualColor} ` +
            `/ 候補 ${result.candidates.join(", ")}`,
        );
      }
    }
  }
  expect(failures, `色 ${colorOk}/26・ID ${idOk}/26`).toEqual([]);
  expect(colorOk).toBe(26);
  expect(idOk).toBe(26);
});

test("通常表示で市ヶ谷・千葉みなと・一ノ割をクリックすると対応する詳細が開く", async ({ page }) => {
  test.setTimeout(180_000);
  await captureMap(page);
  // 一ノ割の標本点は標本画面（z11）では右パネル下に来るため、クリック時は点へ寄せる。
  const cases: Array<{
    sample: Sample;
    heading: string;
    center?: [number, number];
    zoom?: number;
  }> = [
    { sample: SAMPLES.find((s) => s.areaId === "station:003671")!, heading: "市ヶ谷駅" },
    { sample: SAMPLES.find((s) => s.areaId === "station:004201")!, heading: "千葉みなと駅" },
    {
      sample: SAMPLES.find((s) => s.areaId === "wide:002810")!,
      heading: "一ノ割駅（広域駅圏）",
      center: [139.74724472, 35.961854331],
      zoom: 12.5,
    },
  ];
  for (const { sample, heading, center, zoom } of cases) {
    await jump(page, center ?? sample.center, zoom ?? sample.zoom);
    const clickPoint = await page.evaluate((point) => {
      const map = (window as unknown as Record<string, any>).__plan15Map;
      const p = map.project(point);
      const rect = (map.getCanvas() as HTMLCanvasElement).getBoundingClientRect();
      return { x: rect.left + p.x, y: rect.top + p.y };
    }, sample.point);
    await page.mouse.click(clickPoint.x, clickPoint.y);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(".detail-card")).toContainText("円/㎡");
  }
});

// 計画17: 低倍率でも概要の面が再簡略化で消えず、東京の格子点すべてに表示面がある。
async function lowZoomMissing(page: Page, zoom: number) {
  await jump(page, [139.675, 35.7675], zoom);
  return page.evaluate(() => {
    const map = (window as unknown as Record<string, any>).__plan15Map;
    const layers = ["station-fill", "wide-fill", "outside-fill"];
    const visible = map.queryRenderedFeatures({ layers });
    if (visible.length === 0) throw new Error("概要の面が投入されていない");
    const missing: Array<[number, number]> = [];
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < 20; j++) {
        const lng = 139.55 + (139.8 - 139.55) * ((i + 0.5) / 20);
        const lat = 35.685 + (35.85 - 35.685) * ((j + 0.5) / 20);
        const p = map.project([lng, lat]);
        const features = map.queryRenderedFeatures([p.x, p.y], { layers });
        if (!features.some((f: any) => f.properties?.areaId)) missing.push([lng, lat]);
      }
    }
    return missing;
  });
}

test("低倍率の東京 z4〜6 と z4 復帰で格子点400点すべてに表示面がある", async ({ page }) => {
  test.setTimeout(120_000);
  await captureMap(page);
  for (const zoom of [4, 5, 6, 4]) {
    const missing = await lowZoomMissing(page, zoom);
    expect(
      missing.length,
      `z${zoom} 未取得 ${missing.length}/400 先頭: ${missing
        .slice(0, 5)
        .map((p) => p.join(","))
        .join(" / ")}`,
    ).toBe(0);
  }
});
