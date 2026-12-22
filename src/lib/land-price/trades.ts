import { createHash } from "node:crypto";
import { normalizeText, parseCsv } from "./csv.ts";
import { periodIndex } from "./station-supplement.ts";

/**
 * Plan 05 §3.2: normalize official transaction-price CSV rows.
 * Scripts-only module (node:crypto); never import from client code.
 */
export type Trade = {
  hash: string;
  code: string;
  district: string;
  period: number;
  year: number;
  quarter: number;
  unitPrice: number;
};

export type TradesParseResult = {
  trades: Trade[];
  total: number;
  excluded: Record<string, number>;
};

const REQUIRED_COLUMNS = [
  "種類",
  "価格情報区分",
  "地域",
  "市区町村コード",
  "地区名",
  "取引価格（㎡単価）",
  "取引時期",
  "取引の事情等",
] as const;

const EMPTY_REMARKS = new Set(["", "-", "なし"]);

export function parseTradesCsv(text: string): TradesParseResult {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("取引CSVが空です");
  const header = rows[0].map(normalizeText);
  const col = new Map<string, number>();
  for (const name of REQUIRED_COLUMNS) {
    const idx = header.indexOf(normalizeText(name));
    if (idx < 0) throw new Error(`取引CSVに必須列がありません: ${name}`);
    col.set(name, idx);
  }
  const get = (row: string[], name: (typeof REQUIRED_COLUMNS)[number]) =>
    normalizeText(row[col.get(name)!] ?? "");
  const excluded: Record<string, number> = {};
  const exclude = (reason: string) => {
    excluded[reason] = (excluded[reason] ?? 0) + 1;
  };
  const seen = new Set<string>();
  const trades: Trade[] = [];
  for (const row of rows.slice(1)) {
    // First matching reason only, in plan order.
    if (get(row, "価格情報区分") !== "不動産取引価格情報") {
      exclude("価格情報区分");
      continue;
    }
    if (get(row, "種類") !== "宅地(土地)") {
      exclude("種類");
      continue;
    }
    if (get(row, "地域") !== "住宅地") {
      exclude("地域");
      continue;
    }
    const unitPriceText = get(row, "取引価格（㎡単価）").replace(/,/g, "");
    const unitPrice = Number(unitPriceText);
    if (!/^\d+$/.test(unitPriceText) || !Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
      exclude("単価");
      continue;
    }
    if (!EMPTY_REMARKS.has(get(row, "取引の事情等"))) {
      exclude("取引の事情等");
      continue;
    }
    const code = get(row, "市区町村コード");
    if (!/^\d{5}$/.test(code)) {
      exclude("市区町村コード");
      continue;
    }
    const district = get(row, "地区名");
    if (!district) {
      exclude("地区名欠落");
      continue;
    }
    const periodMatch = /^(\d{4})年第([1-4])四半期$/.exec(get(row, "取引時期"));
    if (!periodMatch) {
      exclude("取引時期");
      continue;
    }
    const year = Number(periodMatch[1]);
    const quarter = Number(periodMatch[2]);
    const hash = createHash("sha256").update(row.map(normalizeText).join("\u0000")).digest("hex");
    if (seen.has(hash)) {
      exclude("完全一致の重複");
      continue;
    }
    seen.add(hash);
    trades.push({
      hash,
      code,
      district,
      period: periodIndex(year, quarter),
      year,
      quarter,
      unitPrice,
    });
  }
  return { trades, total: rows.length - 1, excluded };
}
