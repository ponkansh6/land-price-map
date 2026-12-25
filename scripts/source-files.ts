import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
const ROOT = process.cwd();
export const DATA_DIR = path.join(ROOT, ".data");
export const EXTRACTED_DIR = path.join(DATA_DIR, "extracted");
export const S12_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/S12/S12-25/S12-25_GML.zip";
export const N02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip";
export const L01_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-26/L01-26_GML.zip";
export const L02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/L02/L02-26/L02-26_GML.zip";
export const N03_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_GML.zip";

export const S12_ZIP = path.join(DATA_DIR, "S12-25_GML.zip");
export const N02_ZIP = path.join(DATA_DIR, "N02-25_GML.zip");
export const L01_ZIP = path.join(DATA_DIR, "L01-26_GML.zip");
export const L02_ZIP = path.join(DATA_DIR, "L02-26_GML.zip");
export const N03_ZIP = path.join(DATA_DIR, "N03-20260101_GML.zip");

const EXPECTED_SHA256: Record<string, string> = {
  [S12_ZIP]: "0785e932a32b3ec15e1a1345537ae145eafe1c07bf38d5c16c11ee2b391e7a28",
  [N02_ZIP]: "aaf76af133b2e771e538fabc4646d2e443dc1d5a67b221382a28d744e706cc9f",
  [L01_ZIP]: "fad8bbe76d25b682ccf761a492ddc2de001e0345569e044481d62ea84233faf8",
  [L02_ZIP]: "224c3251e287a5b806702659bc3ae649d2e670ac305306d7367302c140390e6b",
  [N03_ZIP]: "1f714fca019e22e6f84012dba420384fc7b49c6ad8bd0a867ab1cfb593a78477",
};

async function exists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

export async function downloadIfMissing(url: string, dest: string): Promise<void> {
  if (await exists(dest)) {
    console.log(`[skip] exists: ${path.relative(ROOT, dest)}`);
    return;
  }
  console.log(`[download] ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`download failed: ${url} (${res.status})`);
  const tmp = `${dest}.tmp`;
  await mkdir(path.dirname(dest), { recursive: true });
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(tmp, buf);
  await rename(tmp, dest);
  console.log(
    `[saved] ${path.relative(ROOT, dest)} (${buf.byteLength.toLocaleString("en-US")} bytes)`,
  );
}

export async function unzipFlat(zipPath: string, files: string[], outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  execFileSync("unzip", ["-o", "-j", zipPath, ...files, "-d", outDir], { stdio: "inherit" });
}

export async function verifySha(filePath: string): Promise<void> {
  const actual = await sha256File(filePath);
  const expected = EXPECTED_SHA256[filePath];
  console.log(`[sha256] ${path.basename(filePath)}: ${actual}`);
  if (!expected) throw new Error(`SHA-256 expected value missing for ${filePath}`);
  if (actual !== expected) {
    throw new Error(
      `SHA-256 mismatch for ${path.basename(filePath)}. expected=${expected} actual=${actual}`,
    );
  }
  console.log(`[ok] ${path.basename(filePath)} SHA-256 matches expected value`);
}
