import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Plan 05 §3.1: fetch official transaction-price CSVs (one prefecture at a
 * time, land only, transaction prices only) plus address reference points
 * and historical L01 for time adjustment. The CSV endpoint key is read from
 * REINFOLIB_CSV_KEY and never written to disk or logs. Re-running replaces
 * the fixed inputs and manifest; normal data:prepare only verifies them.
 */
const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, ".data");
const SEASON_FROM = "20213";
const SEASON_TO = "20262";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchTradeZip(
  prefecture: string,
  key: string,
): Promise<{ raw: Buffer; zipFileName: string | null }> {
  const url =
    "https://www.reinfolib.mlit.go.jp/in-api/api-aur/aur/csv/transactionPrices" +
    `?language=ja&areaCondition=address&prefecture=${prefecture}&transactionPrice=true` +
    `&kind=place&seasonFrom=${SEASON_FROM}&seasonTo=${SEASON_TO}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const res = await fetch(url, { headers: { "Ocp-Apim-Subscription-Key": key } });
    if (res.status === 429 || res.status >= 500) {
      await sleep(10000);
      continue;
    }
    if (!res.ok) throw new Error(`取引CSV取得失敗 ${prefecture}: HTTP ${res.status}`);
    const data = (await res.json()) as {
      processing?: boolean;
      isBase64Encoded?: boolean;
      isExists?: boolean;
      url?: string;
      body?: string;
      zipFileName?: string;
    };
    if (data.isBase64Encoded && data.body) {
      return { raw: Buffer.from(data.body, "base64"), zipFileName: data.zipFileName ?? null };
    }
    if (data.isExists && data.url) {
      const fileRes = await fetch(data.url);
      if (!fileRes.ok) throw new Error(`取引CSV取得失敗 ${prefecture}: HTTP ${fileRes.status}`);
      return {
        raw: Buffer.from(await fileRes.arrayBuffer()),
        zipFileName: data.zipFileName ?? null,
      };
    }
    console.log(`[processing] ${prefecture} attempt=${attempt}`);
    await sleep(15000);
  }
  throw new Error(`取引CSV生成が終わりません: ${prefecture}`);
}

async function download(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${url} (${res.status})`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`[saved] ${path.relative(ROOT, dest)}`);
}

async function main(): Promise<void> {
  const key = process.env.REINFOLIB_CSV_KEY;
  if (!key) throw new Error("REINFOLIB_CSV_KEY が未設定です");
  await mkdir(path.join(DATA_DIR, "trades"), { recursive: true });
  await mkdir(path.join(DATA_DIR, "isj"), { recursive: true });
  const files = [];
  for (let p = 1; p <= 47; p++) {
    const prefecture = String(p).padStart(2, "0");
    const { raw, zipFileName } = await fetchTradeZip(prefecture, key);
    await writeFile(path.join(DATA_DIR, "trades", `${prefecture}.zip`), raw);
    files.push({
      prefecture,
      zipFileName,
      bytes: raw.byteLength,
      sha256: createHash("sha256").update(raw).digest("hex"),
    });
    console.log(`[trades] ${prefecture} ${raw.byteLength} bytes`);
  }
  const manifest = {
    source: "国土交通省 不動産情報ライブラリ 公式CSVダウンロード",
    kind: "place",
    transactionPrice: true,
    seasonFrom: SEASON_FROM,
    seasonTo: SEASON_TO,
    fetchedAt: new Date().toISOString(),
    addressSource: "国土交通省 位置参照情報 大字・町丁目レベル 18.0b（2024年）",
    files,
  };
  await writeFile(
    path.join(DATA_DIR, "trades", "manifest.json"),
    JSON.stringify(manifest, null, 1),
  );
  for (let p = 1; p <= 47; p++) {
    const code = `${String(p).padStart(2, "0")}000`;
    await download(
      `https://nlftp.mlit.go.jp/isj/dls/data/18.0b/${code}-18.0b.zip`,
      path.join(DATA_DIR, "isj", `${code}-18.0b.zip`),
    );
  }
  for (const yy of ["22", "23", "24", "25"]) {
    await download(
      `https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-${yy}/L01-${yy}_GML.zip`,
      path.join(DATA_DIR, `L01-${yy}_GML.zip`),
    );
  }
  console.log("done.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
