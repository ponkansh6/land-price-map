import {
  MAP_BACKGROUND_COLOR,
  areaFillColorExpression,
  pointCircleColorExpression,
} from "@/lib/land-price/bands";

export const INITIAL_BOUNDS: [[number, number], [number, number]] = [
  [129.3, 30.8],
  [146.1, 45.7],
];

export function buildMapStyle() {
  const stationOutlineOpacity = ["interpolate", ["linear"], ["zoom"], 8, 0, 10, 0.35, 12, 0.95];

  return {
    version: 8,
    sources: {
      railways: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution:
          '<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html" target="_blank" rel="noreferrer">国土数値情報（鉄道）加工</a>',
      },
      areas: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        // 概要（200m）・詳細（10m）とも生成時に簡略化済み。再簡略化すると
        // 低倍率で小さな駅圏が消えるため止める（計画17。計画15の不透明色は維持）。
        tolerance: 0,
      },
      points: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      selection: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": MAP_BACKGROUND_COLOR },
      },
      {
        id: "outside-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "outside"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 1,
        },
      },
      {
        id: "wide-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "wide"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 1,
        },
      },
      {
        id: "station-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "station"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 1,
        },
      },
      {
        // Prefecture border inside station/wide zones (plan 18): above the
        // fills, below railways/borders/outlines/points/selection, and
        // thinner and fainter than the existing prefecture border.
        id: "zone-prefecture-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "zone-prefecture"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": "#5b6b66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.2, 8, 0.55, 12, 1, 15, 1.2],
          "line-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            0.25,
            8,
            0.45,
            12,
            0.6,
            15,
            0.65,
          ],
        },
      },
      ...[
        {
          railClass: "regular",
          id: "railway",
          color: "#52667a",
          widths: [0.45, 0.55, 0.7, 1, 1.6],
        },
        {
          railClass: "limitedExpress",
          id: "limitedExpress",
          color: "#55466e",
          widths: [0.65, 0.8, 1.05, 1.5, 2.3],
        },
        {
          railClass: "shinkansen",
          id: "shinkansen",
          color: "#173954",
          widths: [0.85, 1.05, 1.4, 2, 3.1],
        },
      ].flatMap(({ railClass, id, color, widths }) =>
        [true, false].map((casing) => ({
          id: casing ? id + "-casing" : id,
          type: "line",
          source: "railways",
          filter: ["==", ["get", "railClass"], railClass],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": casing ? "#fff" : color,
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              ...[4, 6, 8, 10, 13].flatMap((z, i) => [z, widths[i] + (casing ? 1.2 : 0)]),
            ],
            "line-opacity": casing
              ? ["interpolate", ["linear"], ["zoom"], 6, 0, 10, 0.45]
              : ["interpolate", ["linear"], ["zoom"], 4, 0.25, 6, 0.32, 8, 0.45, 10, 0.6, 13, 0.75],
          },
        })),
      ),
      {
        id: "areas-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "municipal"],
        paint: {
          "line-color": "#5b6b66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.12, 8, 0.4, 12, 0.8],
          "line-opacity": 0.55,
        },
      },
      {
        id: "other-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "other-outline"],
        paint: {
          "line-color": "#5b6b66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.2, 8, 0.7, 12, 1.4],
          "line-opacity": 0.9,
        },
      },
      {
        id: "prefecture-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "prefecture"],
        paint: {
          "line-color": "#5b6b66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.24, 8, 0.82, 12, 1.65],
          "line-opacity": 0.9,
        },
      },
      {
        id: "wide-outline",
        type: "line",
        source: "areas",
        filter: [
          "all",
          ["!", ["has", "clipped"]],
          ["in", ["get", "kind"], ["literal", ["wide", "wide-edge"]]],
        ],
        paint: {
          "line-color": "#173d36",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 10, 1, 12, 2],
          "line-dasharray": [2.5, 1.8],
          "line-opacity": stationOutlineOpacity,
        },
      },
      {
        id: "station-outline",
        type: "line",
        source: "areas",
        filter: [
          "all",
          ["!", ["has", "clipped"]],
          ["in", ["get", "kind"], ["literal", ["station", "station-edge"]]],
        ],
        paint: {
          "line-color": "#173d36",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 10, 0.8, 12, 1.7],
          "line-opacity": stationOutlineOpacity,
        },
      },
      {
        id: "points-circle",
        type: "circle",
        source: "points",
        minzoom: 10,
        paint: {
          "circle-color": pointCircleColorExpression(),
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 6, 17, 9],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1,
          "circle-opacity": 0.92,
        },
      },
      {
        id: "selection-fill",
        type: "fill",
        source: "selection",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: {
          "fill-color": "#188467",
          "fill-opacity": 0.12,
        },
      },
      {
        id: "selection-line",
        filter: ["!", ["has", "clipped"]],
        type: "line",
        source: "selection",
        paint: {
          "line-color": "#173d36",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.5, 10, 2.5, 14, 3.5],
        },
      },
      {
        id: "selection-point",
        type: "circle",
        source: "selection",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 6, 14, 10, 17, 13],
          "circle-color": "rgba(24,132,103,0.15)",
          "circle-stroke-color": "#173d36",
          "circle-stroke-width": 2.5,
        },
      },
    ],
  };
}
