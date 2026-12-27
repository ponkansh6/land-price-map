import type { Metadata } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "地価マップ",
  description:
    "JR上位1,000駅と条件を満たす私鉄・地下鉄などの徒歩15分圏、東京23区外で駅の密集度に応じて設ける広域駅圏（15分超〜60分）と駅圏外の市区町村で、2026年の住宅地価（公示・都道府県地価調査、一部の駅圏は土地取引を含む参考値）を表示します。",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
