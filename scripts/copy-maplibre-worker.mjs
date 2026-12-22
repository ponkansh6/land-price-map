import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public", "maplibre");

const maplibrePackageJson = require.resolve("maplibre-gl/package.json");
const distDir = path.join(path.dirname(maplibrePackageJson), "dist");

const files = ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"];

await mkdir(outDir, { recursive: true });
await Promise.all(files.map((file) => copyFile(path.join(distDir, file), path.join(outDir, file))));

console.log(`[copy-maplibre-worker] copied ${files.join(", ")} to public/maplibre/`);
