import type { Metadata } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "地価マップ",
  description:
    "JR乗降客数上位800駅の徒歩15分相当圏、指定7都府県以外の駅の広域駅圏（45分相当）と駅圏外の市区町村で、2026年の住宅地価（公示・都道府県地価調査、一部の駅圏は土地取引を含む参考値）を表示します。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
