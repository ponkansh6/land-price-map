# 地価マップ

JR上位800駅の徒歩15分圏と駅圏外の市区町村別地価を同じ地図に表示する Web アプリです。2026年の住宅地価（地価公示・都道府県地価調査）を使います。

## 概要

- JR在来線・新幹線のうち、2024年度のJR公表値（乗降客数 人/日）を集計した上位800駅を対象
- 駅代表点から直線1.2km以内の住宅地地点を最寄り駅へ一意に割り当て、駅ごとに中央値を表示
- どの対象駅からも直線1.2kmを超える地点は、所在する市区町村（行政区単位）ごとに駅圏外の中央値を表示
- 2026年 地価公示（L01、1月1日）と都道府県地価調査（L02、7月1日）を併記し、共通地点は公示を採用
- 拡大時は個別地点の価格・住所・出典・評価日を表示
- 地図背景は国土地理院タイル（淡色地図）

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

- 原本（国土交通省 国土数値情報）:
  - S12 駅別乗降客数データ（2024年度）: https://nlftp.mlit.go.jp/ksj/gml/data/S12/S12-25/S12-25_GML.zip
  - N02 鉄道データ（2025年度版）: https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip
  - L01 地価公示データ（2026年）: https://nlftp.mlit.go.jp/ksj/gml/data/L01/L01-26/L01-26_GML.zip
  - L02 都道府県地価調査データ（2026年）: https://nlftp.mlit.go.jp/ksj/gml/data/L02/L02-26/L02-26_GML.zip
  - N03 行政区域データ（2026年1月1日時点）: https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_GML.zip
- `.data/` に原本をダウンロード（既存なら再利用）し、毎回 SHA-256 を検証（不一致時は期待値と実測値を出して停止）
- 期待 SHA-256:
  - S12-25_GML.zip: `0785e932a32b3ec15e1a1345537ae145eafe1c07bf38d5c16c11ee2b391e7a28`
  - N02-25_GML.zip: `aaf76af133b2e771e538fabc4646d2e443dc1d5a67b221382a28d744e706cc9f`
  - L01-26_GML.zip: `fad8bbe76d25b682ccf761a492ddc2de001e0345569e044481d62ea84233faf8`
  - L02-26_GML.zip: `224c3251e287a5b806702659bc3ae649d2e670ac305306d7367302c140390e6b`
  - N03-20260101_GML.zip: `1f714fca019e22e6f84012dba420384fc7b49c6ad8bd0a867ab1cfb593a78477`
- 加工:
  - S12からJR（S12_005が1/2）の代表行（S12_058=1, S12_059=1）の乗降客数（S12_061）を駅ID（S12_001g）ごとに合計し、上位800駅を確定
  - N02のJR駅位置と駅IDで結合（不一致は停止）
  - L01/L02から住宅地（用途000）のみ抽出し、出典付きID・評価日を付与
  - L02の共通フラグ1は除外。フラグ0でも同一市区町村コード・同一住所かつ10m以下のL01が1件あればL02を除外（監査ログ出力、曖昧な候補は停止）
  - 駅代表点から直線1.2km以内の地点を最寄り対象駅へ一意に割当（同距離は駅ID昇順）。対象外駅での先取りはしない
  - 駅ごとに1面（直線円の二等分線による切り取り）・1統計（中央値・件数・出典内訳）を出力
  - 駅圏外の地点は市区町村別に集計。市区町村面はN03をmapshaperで簡略化し、駅面を切り抜いて出力（schemaVersion 4）
  - `public/data/2026/areas.geojson` / `public/data/2026/points.geojson` を生成（2件目の更新に失敗した場合は1件目を復元）。生成中は配信しない
- 原本異常や結合漏れ・重複・件数不一致がある場合は停止。成功時は件数・除外理由・駅別分布・出力サイズ/gzipサイズを表示

## 出典・ライセンス

- 出典: 国土交通省 国土数値情報（S12 駅別乗降客数データ 2024年度 / N02 鉄道データ 2025年度版 / L01 地価公示データ 2026年 / L02 都道府県地価調査データ 2026年 / N03 行政区域データ 2026年）
- ライセンス: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja)（出典表示により利用・加工可）
- 背景地図: [国土地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（出典：国土地理院）
- 表示する中央値は駅圏内または駅圏外の住宅地公示・調査地点の中央値であり、区域内すべての土地価格や相場を表すものではありません。徒歩15分相当は直線1.2kmの近似で、道路や勾配は考慮していません。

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

- 価格は 2026年の住宅地（公示・都道府県地価調査）のみ（商業地等は含まない）
- 中央値は公示・調査地点ベースで、駅周辺の全宅地価格を代表しない
- 徒歩15分圏は直線距離の近似。表示面も近似形状
- 乗降客数は公表値の集計で、乗換重複や非公開・集計差があり得る
- `public/data/2026/*.geojson` は `pnpm data:prepare` で再生成する
