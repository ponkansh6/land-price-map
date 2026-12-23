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

export function pointCircleColorExpression(): unknown[] {
  return stepExpression("price");
}

function stepExpression(field: string): unknown[] {
  return [
    "step",
    ["get", field],
    PRICE_BANDS[0].color,
    ...PRICE_BANDS.slice(1).flatMap((band) => [band.min, band.color]),
  ];
}

export function areaFillColorExpression(): unknown[] {
  return [
    "case",
    ["any", ["==", ["get", "displayCount"], 0], ["==", ["get", "displayMedian"], null]],
    NO_DATA_COLOR,
    stepExpression("displayMedian"),
  ];
}

const priceFormatter = new Intl.NumberFormat("ja-JP");

export function formatPrice(price: number | null): string {
  if (price === null) return "データなし";
  return `${priceFormatter.format(price)} 円/㎡`;
}
