// Run from the project root with node scripts/probe-low-zoom.mjs.
// Compare only the visible fills. No production files are written.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import mapshaper from "mapshaper";
import { displayFeatures, resolveMergedAreas } from "../src/lib/land-price/area-details.ts";
import { geometryBounds, pointInGeometry } from "../src/lib/land-price/geometry.ts";

const overview = JSON.parse(readFileSync("public/data/2026/area-overview.geojson", "utf8"));
const order = ["station", "wide", "outside"];
const fills = resolveMergedAreas(overview.features)
  .flatMap((a) => displayFeatures(a))
  .filter((f) => order.includes(f.properties.kind));
const bounds = fills.map((f) => geometryBounds(f.geometry));
const tests = [
  [139.55, 35.685, 139.8, 35.85],
  [135.45, 34.65, 135.6, 34.77],
  [136.86, 35.12, 137.02, 35.22],
];
const samples = tests.map(([w, s, e, n]) => {
  const local = fills
    .filter((_, i) => {
      const [a, b, c, d] = bounds[i];
      return a <= e && b <= n && c >= w && d >= s;
    })
    .sort((a, b) => order.indexOf(a.properties.kind) - order.indexOf(b.properties.kind));
  return Array.from({ length: 400 }, (_, i) => {
    const point = [
      w + ((e - w) * ((i % 20) + 0.5)) / 20,
      s + ((n - s) * (Math.floor(i / 20) + 0.5)) / 20,
    ];
    return { point, id: local.find((f) => pointInGeometry(point, f.geometry))?.properties.areaId };
  }).filter((p) => p.id);
});
const collection = (features) => ({ type: "FeatureCollection", features });
async function coarse(meters) {
  const result = await mapshaper.applyCommands(
    `-i in.geojson -simplify dp interval=${meters}m keep-shapes -o format=geojson out.geojson`,
    { "in.geojson": JSON.stringify(collection(fills)) },
  );
  const shapes = JSON.parse(result["out.geojson"]).features;
  if (shapes.length !== fills.length) throw Error("Feature count changed");
  return fills.map((f, i) => {
    if (shapes[i].properties.areaId !== f.properties.areaId || !shapes[i].geometry)
      throw Error(f.id);
    return { ...f, geometry: shapes[i].geometry };
  });
}
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 800, height: 600 },
    deviceScaleFactor: 1,
  });
  page.on("pageerror", (e) => console.error(e));
  let payload;
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<style>body{margin:0}#map{width:800px;height:600px}</style><div id="map"></div>',
      });
    if (path === "/data") return route.fulfill({ contentType: "application/json", body: payload });
    if (/^\/maplibre-gl(-shared|-worker)?\.mjs$/.test(path))
      return route.fulfill({
        contentType: "text/javascript",
        path: "node_modules/maplibre-gl/dist" + path,
      });
    return route.abort();
  });
  await page.goto("http://localhost/");
  await page.evaluate(async () => {
    window.ml = await import("/maplibre-gl.mjs");
    window.ml.setWorkerUrl("/maplibre-gl-worker.mjs");
  });
  const timingOnly = process.argv.includes("--timing");
  for (const meters of timingOnly ? [0] : [0, 100, 400, 1000]) {
    const features = meters ? await coarse(meters) : fills;
    payload = JSON.stringify(collection(features));
    console.log({
      meters,
      features: features.length,
      vertices: features.reduce(
        (sum, f) => sum + f.geometry.coordinates.flat(Infinity).length / 2,
        0,
      ),
    });
    await page.evaluate(async () => {
      window.data = await (await fetch("/data")).json();
    });
    for (const tolerance of timingOnly ? [0.75, 0, 0, 0.75] : meters ? [0] : [0.75, 0]) {
      const times = [];
      for (let trial = 0; trial < 3; trial++) {
        const results = await page.evaluate(
          async ({ tolerance, tests, samples, order, trial }) => {
            const map = new window.ml.Map({
              container: "map",
              center: [139.675, 35.7675],
              zoom: 4,
              attributionControl: false,
              fadeDuration: 0,
              canvasContextAttributes: { preserveDrawingBuffer: true },
              style: {
                version: 8,
                sources: {},
                layers: [{ id: "bg", type: "background", paint: { "background-color": "white" } }],
              },
            });
            const errors = [];
            map.on("error", (e) => errors.push(String(e.error)));
            await map.once("idle");
            const start = performance.now();
            map.addSource("areas", { type: "geojson", data: window.data, tolerance });
            for (const kind of [...order].reverse())
              map.addLayer({
                id: kind,
                type: "fill",
                source: "areas",
                filter: ["==", ["get", "kind"], kind],
                paint: { "fill-color": "black" },
              });
            await map.once("idle");
            const ms = Math.round(performance.now() - start);
            const rows = [];
            if (trial === 2)
              for (const [i, [w, s, e, n]] of tests.entries()) {
                for (const z of [4, 5, 6, 7, 8, 9]) {
                  if (i || z !== 4) {
                    map.jumpTo({ center: [(w + e) / 2, (s + n) / 2], zoom: z });
                    await map.once("idle");
                  }
                  const a = map.project([w, n]),
                    b = map.project([e, s]);
                  const canvas = document.createElement("canvas");
                  canvas.width = 800;
                  canvas.height = 600;
                  const ctx = canvas.getContext("2d");
                  ctx.drawImage(map.getCanvas(), 0, 0);
                  const pixels = ctx.getImageData(
                    Math.ceil(a.x),
                    Math.ceil(a.y),
                    Math.floor(b.x) - Math.ceil(a.x),
                    Math.floor(b.y) - Math.ceil(a.y),
                  ).data;
                  let white = 0;
                  for (let j = 0; j < pixels.length; j += 4) white += Number(pixels[j] === 255);
                  let miss = 0,
                    wrong = 0;
                  for (const { point, id } of samples[i]) {
                    const hit = map.queryRenderedFeatures(map.project(point), { layers: order })[0];
                    if (!hit) miss++;
                    else if (hit.properties.areaId !== id) wrong++;
                  }
                  rows.push([i, z, white, pixels.length / 4, miss, wrong, samples[i].length]);
                }
              }
            map.remove();
            if (errors.length) throw Error(errors.join());
            return { ms, rows };
          },
          { tolerance, tests, samples, order, trial: timingOnly ? -1 : trial },
        );
        times.push(results.ms);
        if (trial < 2) continue;
        // Rows: city index, zoom, pure background pixels, all pixels, no hit, different ID, samples.
        console.log(JSON.stringify({ meters, tolerance, times, rows: results.rows }));
      }
    }
  }
} finally {
  await browser.close();
}
