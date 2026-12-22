# 地価マップ

2026年の地価公示（住宅地）を地図で表示する Web アプリです。JR駅から徒歩15分相当の圏内は最寄り駅別、圏外は市区町村別に中央値を表示し、拡大すると個別の公示地点を確認できます。

## 概要

- 住宅地（L01_002=000）のみ表示
- JR駅から直線1.2km以内は最寄り駅・市区町村別、圏外は市区町村別の中央値を表示
- 拡大時は公示地点の価格を表示
- 地域一覧から市区町村/地点を選択可能
- 地図背景は国土地理院タイル（淡色地図）
- 徒歩15分圏は80m/分として直線距離で近似し、実際の道路経路や勾配は考慮しない

## ローカル開発

```bash
pnpm install
pnpm dev
```

`http://127.0.0.1:3000` で確認できます。`dev` / `build` の前に `scripts/copy-maplibre-worker.mjs` が MapLibre の worker（`maplibre-gl-worker.mjs` / `maplibre-gl-shared.mjs`）を `public/maplibre/` へコピーします（生成物）。

## データ再生成

```bash
pnpm data:prepare
```

- 原本:
  - L01: https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-26/L01-26_GML.zip
  - N03: https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_GML.zip
  - N02: https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip（JR在来線・新幹線の駅）
- `.data/` に原本をダウンロード（既存なら再利用）し、SHA-256 を表示
- L01 の期待 SHA-256: `fad8bbe76d25b682ccf761a492ddc2de001e0345569e044481d62ea84233faf8`（不一致時は処理を停止）
- 必要ファイルのみ展開後、mapshaper で行政区域を簡略化
  - 実行コマンド（スクリプト内で表示）:
    - `node_modules/.bin/mapshaper <N03-20260101.shp> -simplify 0.5% keep-shapes -filter-fields N03_001,N03_003,N03_004,N03_005,N03_007 -dissolve N03_007 copy-fields=N03_001,N03_003,N03_004,N03_005 -clean only-arcs snap-interval=0.0001 -o format=geojson precision=0.0001 .data/n03-simplified.geojson`
- 加工:
  - L01 から住宅地のみ抽出（`L01_002 === "000"`）
  - JR駅グループ（N02_005g）ごとに駅位置を代表化し、1,200m以内の地点は最寄り駅へ一意に割当
  - 市区町村と最寄り駅の組ごとに圏内の価格中央値、圏外は市区町村ごとに中央値を集計
  - 地点は球面距離、表示面は区域ごとの2D平面上で駅圏とVoronoiセルを交差して判定。圏外の市区町村面を下に敷き、圏内面を上に重ねて見た目を分ける
  - N03 境界と結合し、`public/data/2026/areas.geojson` / `public/data/2026/points.geojson` を生成（圧縮JSON、2件目の更新に失敗した場合は1件目を復元）。強制終了や同時実行の際の2ファイル間の整合性は保証されないため、生成中は配信しない
- 住宅地が0件の場合や結合漏れがある場合は停止。成功時は件数・中央値・価格帯別件数・未結合コード・欠損区域数・出力サイズ/gzipサイズを表示

## 出典・ライセンス

- 出典: 国土交通省 国土数値情報 地価公示データ（L01-2026）/ 行政区域データ（N03-2026）
- ライセンス: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)（出典表示により利用・加工可）
- 背景地図: [国土地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（出典：国土地理院）
- 表示する中央値は各区域内の公示地点（標準地）の中央値であり、区域内すべての土地価格を表すものではありません。駅圏の表示面は近似形状です。

## 検証

```bash
pnpm verify
```

個別実行:

```bash
pnpm run format:check
pnpm run lint
pnpm run type-check
pnpm test
pnpm build
```

## E2E

Playwright は `pnpm start` を使うため、先にビルドが必要です。初回のみブラウザの導入が必要です。

```bash
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

地図タイルとデータ取得は e2e 内で route 差し替えします。

## 制約・メモ

- 価格は 2026年地価公示の住宅地のみ（商業地等は含まない）
- 中央値は公示地点ベースで、区域内の全宅地価格を代表しない
- 簡略化した境界は表示用であり、厳密な行政界の参照用途には不向き
- `public/data/2026/*.geojson` は `pnpm data:prepare` で再生成する
