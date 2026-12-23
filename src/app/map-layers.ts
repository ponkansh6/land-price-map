import { areaFillColorExpression, pointCircleColorExpression } from "@/lib/land-price/bands";

export const GSI_PALE_TILES = "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png";
export const GSI_ATTRIBUTION =
  '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">出典：国土地理院</a>';

export const INITIAL_BOUNDS: [[number, number], [number, number]] = [
  [122.5, 24],
  [146.5, 45.8],
];

export function buildMapStyle(): Record<string, unknown> {
  const stationOutlineOpacity = ["interpolate", ["linear"], ["zoom"], 8, 0, 10, 0.35, 12, 0.95];

  return {
    version: 8,
    sources: {
      gsi: {
        type: "raster",
        tiles: [GSI_PALE_TILES],
        tileSize: 256,
        attribution: GSI_ATTRIBUTION,
        minzoom: 2,
        maxzoom: 18,
      },
      areas: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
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
        paint: { "background-color": "#eef2ee" },
      },
      {
        id: "gsi-pale",
        type: "raster",
        source: "gsi",
        paint: { "raster-opacity": 0.9, "raster-saturation": -0.15 },
      },
      {
        id: "outside-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "outside"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 0.68,
        },
      },
      {
        id: "wide-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "wide"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 0.68,
        },
      },
      {
        id: "station-fill",
        type: "fill",
        source: "areas",
        filter: ["==", ["get", "kind"], "station"],
        paint: {
          "fill-color": areaFillColorExpression(),
          "fill-opacity": 0.68,
        },
      },
      {
        id: "areas-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "outside"],
        paint: {
          "line-color": "#5b6b66",
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.2, 8, 0.7, 12, 1.4],
          "line-opacity": 0.9,
        },
      },
      {
        id: "wide-outline",
        type: "line",
        source: "areas",
        filter: ["==", ["get", "kind"], "wide"],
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
        filter: ["==", ["get", "kind"], "station"],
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
