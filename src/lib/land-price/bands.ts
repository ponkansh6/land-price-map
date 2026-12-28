export type PriceBand = {
  min: number;
  label: string;
  color: string;
};

export const PRICE_BANDS: readonly PriceBand[] = [
  { min: 0, label: "2未満", color: "#467BB5" },
  { min: 20000, label: "2以上4未満", color: "#50B5B0" },
  { min: 40000, label: "4以上6未満", color: "#16883E" },
  { min: 60000, label: "6以上8未満", color: "#BDDB58" },
  { min: 80000, label: "8以上10未満", color: "#FFDF00" },
  { min: 100000, label: "10以上20未満", color: "#ED601A" },
  { min: 200000, label: "20以上50未満", color: "#D83843" },
  { min: 500000, label: "50以上", color: "#9E0142" },
] as const;

export const NO_DATA_COLOR = "#D5DBD9";
export const NO_DATA_LABEL = "データなし";

export function bandForPrice(price: number | null): PriceBand | null {
  if (price === null || !Number.isFinite(price) || price <= 0) return null;
  for (let i = PRICE_BANDS.length - 1; i >= 0; i--) {
    const band = PRICE_BANDS[i];
    if (price >= band.min) return band;
  }
  return null;
}

// 地図の背景（海）色。区域の色はこの色への事前合成で作るため、共通定数として持つ。
export const MAP_BACKGROUND_COLOR = "#c8e6f3";

// 元色を背景色に不透明度0.68で一度合成した不透明色。区域を半透明で重ねると
// タイル境界などで二重に塗られた部分だけ濃くなり別の価格帯に見えるため、
// 区域はこの合成色を不透明で塗る（計画15）。地点と凡例は元色のまま。
function blendOverBackground(color: string): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const blended = [1, 3, 5].map((i) =>
    Math.round((channel(color, i) * 68 + channel(MAP_BACKGROUND_COLOR, i) * 32) / 100)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase(),
  );
  return `#${blended.join("")}`;
}

const AREA_BAND_COLORS: readonly string[] = PRICE_BANDS.map((band) =>
  blendOverBackground(band.color),
);
const AREA_NO_DATA_COLOR = blendOverBackground(NO_DATA_COLOR);

export function pointCircleColorExpression(): unknown[] {
  return stepExpression(
    "price",
    PRICE_BANDS.map((band) => band.color),
  );
}

function stepExpression(field: string, colors: readonly string[]): unknown[] {
  return [
    "step",
    ["get", field],
    colors[0],
    ...PRICE_BANDS.slice(1).flatMap((band, i) => [band.min, colors[i + 1]]),
  ];
}

export function areaFillColorExpression(): unknown[] {
  return [
    "case",
    ["any", ["==", ["get", "displayCount"], 0], ["==", ["get", "displayMedian"], null]],
    AREA_NO_DATA_COLOR,
    stepExpression("displayMedian", AREA_BAND_COLORS),
  ];
}

const priceFormatter = new Intl.NumberFormat("ja-JP");

export function formatPrice(price: number | null): string {
  if (price === null) return "データなし";
  return `${priceFormatter.format(price)} 円/㎡`;
}
