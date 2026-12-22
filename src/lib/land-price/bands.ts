export type PriceBand = {
  min: number;
  label: string;
  color: string;
};

export const PRICE_BANDS: readonly PriceBand[] = [
  { min: 0, label: "3未満", color: "#2166AC" },
  { min: 30000, label: "3以上5未満", color: "#67A9CF" },
  { min: 50000, label: "5以上10未満", color: "#66C2A5" },
  { min: 100000, label: "10以上20未満", color: "#FEE08B" },
  { min: 200000, label: "20以上50未満", color: "#FDAE61" },
  { min: 500000, label: "50以上100未満", color: "#F46D43" },
  { min: 1000000, label: "100以上", color: "#9E0142" },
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
  return [
    "step",
    ["get", "price"],
    "#2166AC",
    30000,
    "#67A9CF",
    50000,
    "#66C2A5",
    100000,
    "#FEE08B",
    200000,
    "#FDAE61",
    500000,
    "#F46D43",
    1000000,
    "#9E0142",
  ];
}

export function areaFillColorExpression(): unknown[] {
  return [
    "case",
    ["any", ["==", ["get", "count"], 0], ["==", ["get", "median"], null]],
    "#D5DBD9",
    [
      "step",
      ["get", "median"],
      "#2166AC",
      30000,
      "#67A9CF",
      50000,
      "#66C2A5",
      100000,
      "#FEE08B",
      200000,
      "#FDAE61",
      500000,
      "#F46D43",
      1000000,
      "#9E0142",
    ],
  ];
}

const priceFormatter = new Intl.NumberFormat("ja-JP");

export function formatPrice(price: number | null): string {
  if (price === null) return "データなし";
  return `${priceFormatter.format(price)} 円/㎡`;
}
