# 11　市区町村境界をさらに薄く細くし、東京23区外の対象駅にも広域駅圏を適用する

**実装済み・以下は着手時の計画**　2026-12-25、調査時点 `0fc5fa1`。10の実装済み状態から始める。単独で作業し、実装時も **tdd** と **frontend-design** を併用する。

## 1　完成条件と仕様の解釈

- 全国で、同じ都道府県内の市区町村の共有境界だけを、現行より薄く、かつ細くする。都道府県境、海岸、駅圏、鉄道、選択中の強調線は従来の描画設定を維持する。
- 採用済みの駅のうち、**駅代表点が東京23区にある駅だけ**を広域駅圏の対象から外す。立川・吉祥寺・八王子には広域駅圏ができ、新宿・四ツ谷にはできない。東京都の町村部も対象。全国の政令指定都市の区は引き続き対象。
- 今回は広域駅圏の適用範囲の変更と解釈する。非JRの採用対象は引き続き東京都外。近接除外の基準駅も東京都外の対象JR駅のまま。対象駅、乗降客数、順位、徒歩15分圏、取引補完値は変えない。
- 区境・都県境をまたぐ割当を認める。23区内にある地点も、どの駅の15分圏にも入らず、区外の対象駅から4.8km以内なら広域に入り得る。23区の境界で面を切らない。地図・一覧・詳細・地点情報すべてで同じ集計を使う。

### 着手手順

1. `git status --short --branch`、AGENTS.md、README.md、package.json と両スキルを読む。コードを書く前に `node_modules/next/dist/docs/01-app/` の `01-getting-started/05-server-and-client-components.md` と `03-api-reference/03-file-conventions/public-folder.md` を読む。Node 24.22.1、pnpm 11.9.0。
2. `pnpm verify`、`pnpm test:e2e` で既存の失敗を記録。§6の変更前画像を保存。配信元3ファイルと data/coastal-zones.json のハッシュを控え、比較用に作業ツリー外へコピーする。未コミットのデータを上書きしない。
3. §2〜5を順に進める。テストを一つ変更・追加するごとに対象ファイルだけ実行し、期待値と実際の差を記録する（Red）。最小変更後に同じコマンドで再確認（Green）。重複整理後に関連テストも再実行（Refactor）。構文・import・環境エラーは Red に含めない。既存挙動の保護テストは初回成功でもよい。

## 2　テクニカルキーポイント　市区町村の線幅と不透明度を独立に下げる

`pnpm exec vitest run src/app/map-layers.test.ts`。変更箇所は `src/app/map-layers.ts` の buildMapStyle。以下は目視比較を始めるための提案値。幅は z4 / z8 / z12 の順、単位は px。

| レイヤー | 現在の幅 | 提案する幅 | line-opacity |
|---|---|---|---|
| areas-outline（municipal） | 0.16 / 0.55 / 1.1 | 0.12 / 0.40 / 0.80 | 0.72 → 0.55 |
| prefecture-outline（prefecture） | 0.2 / 0.7 / 1.4 | 変更なし | 0.9 を維持 |

1. 「市境だけ淡くする」の期待値を 0.55 に変え、現状の 0.72 で失敗を確認。該当レイヤーの line-opacity を変更する。
2. 「各ズームで…」の areas-outline の幅を更新し、旧配列で失敗を確認。line-width の出力値3個だけ変更。補間方式 linear、ズーム位置、色 #5b6b66、描画順を維持。IDで取得した両レイヤーの filter がそれぞれ municipal / prefecture を選ぶことも検証する。
3. `src/lib/land-price/borders.ts` の markBorders は同県の一致する共有辺を両側に記録するため、重ね描き後の見た目を§6で判断する。概要・詳細の簡略化で一致しない辺は県境側に残り得る。濃い線が残ったら kind を調べる。県境側の一括変更や地図全体の透過は避ける。駅圏の再生成前にこの変更単独で比較しておく。

## 3　テクニカルキーポイント　広域判定と非JR採用判定を分離する

対象は `src/lib/land-price/` 内。現行の station-prefectures.ts は N03_007 の先頭2桁だけを残す。この段階で23区と多摩が同じ「13」になる。WIDE_EXCLUDED_PREFECTURES から13を消すだけでは新宿にも広域が付く。

### 3.1　まず選定結果で失敗を再現

`pnpm exec vitest run src/lib/land-price/station-selection.test.ts`

- 既存の rect、ranked、station を再利用。重ならない矩形 13104・13202 にそれぞれJR駅 A・B を置く。非JR候補なしで selectStations を実行。両駅が採用され、prefectures は両方 "13"、wideIds は B だけを期待する。現行は空集合になる。結果のID集合まで比較する。
- 続いて、しきい値を超える13202内の非JR候補 C は excludedTokyo に計上し不採用。さらに都境の両側に B と神奈川の候補 D を近接配置し、東京都外の基準JR駅が遠ければ D は採用・広域対象とする。B を近接除外の基準に誤用すると D が消える。神奈川4.8km・他県1.2kmの既存テストを残す。

### 3.2　所在地を一回の走査で求める実装案

1. station-prefectures.ts の既存 bbox → pointInGeometry の走査を共通化する。各駅で一致した5桁の自治体コードを集め、先頭2桁の集合と、23区内かどうかの集合を作る。parseMunicipalities の code は5桁の文字列。**"13101" 以上 "13123" 以下**を区内とする。駅名、末尾の「区」、緯度経度の矩形だけで決めない。
2. 返り値の案は駅IDをキーとする Map で、値は { prefecture: string, inTokyo23: boolean }。同県・同じ区分なら複数一致も可。複数県、区内と区外の混在、例外のない未一致は駅ID・名称・座標・候補コードを集めて停止する。配列の先頭で決めない。
3. 一致ゼロのときだけ使う例外を、既存の住所コメントに従い四ツ谷 003728 と大井競馬場前 004251 はともに { prefecture: "13", inTokyo23: true } とする。都コードだけで区内と推定しない。既存の県コード検証も保つ。
4. station-selection.ts でJRと非JR候補の所在地を一括解決。そこから現行の2桁の prefectures を作り、basis、excludedTokyo、isNearBasisJr の条件はそのまま使う。最後に **採用後の stations だけ**から区内でないIDを wideIds に入れる。所在地欠落はエラー。StationSelection の外部形式を維持する。
5. `rg 'resolveStationPrefectures|STATION_PREFECTURE_EXCEPTIONS|wideStationIds|WIDE_EXCLUDED_PREFECTURES' src scripts` で全参照を確認。旧関数を置換する場合はテストの import と例外引数も更新。不要になった都単位の広域除外定数と「広域対象＝近接基準駅」というコメントを整理する。

### 3.3　判定を取り違えないための追加テスト

`pnpm exec vitest run src/lib/land-price/station-prefectures.test.ts src/lib/land-price/station-selection.test.ts`

| 入力 | 期待 |
|---|---|
| 13101、13123 | 両端とも広域対象外 |
| 13201、13303、14101 | 都内の市・町、他県の区は広域対象 |
| 13101 と 13102 の重なり、13201 と 13202 の重なり | 前者は区内、後者は区外で確定 |
| 13123 と 13201 の重なり | 同じ13でも曖昧として停止 |
| 例外駅がどの面にも入らない場合と、13201の面に入る場合 | 前者だけ例外を適用、後者は面を優先 |

旧「東京都のみ除外」のテストを新仕様に差し替える。残り46道府県の網羅、穴、飛び地、複数県、未解決の検証は残す。

### 3.4　選定から集計まで通す

`pnpm exec vitest run src/lib/land-price/jr-zones.test.ts src/lib/land-price/station-selection.test.ts`

- selectStations の stations と wideIds をそのまま buildZones に渡す小規模テストを追加。例として緯度35.5、経度139.50に市部駅、139.56に区内駅、境界139.53。経度139.535の区内地点は両駅から1.2km超で、近い区内駅には広域がないため市部駅の wide に入る。139.55の地点は区内駅の station、139.59の地点は outside。矩形は全地点を含める。
- assignments、地点の areaId、面の kind・stationId・count・median を照合。区内駅の wide がないことも確認。1,200m以下を最優先、1,200m超〜4,800m以下で対象駅の最短距離、同距離は駅ID順という既存仕様を維持する。
- jr-zones.ts の widePolygon は広域対象同士の二等分線で分けてから全駅の15分圏を引く。既存の距離計算、16角形、cutMunicipalities を再利用する。既存の隣県の広域面や駅圏外の統計も変わり得る。

## 4　テクニカルキーポイント　配信データと取引補完の整合性

現行の public/data/2026/areas.geojson を読み取った基準値。schemaVersion は9。README の古い版番号を生成処理へ転記しない。

| kind | 面数 | 公的地点数 |
|---|---:|---:|
| station | 1,481 | 7,507 |
| wide | 1,281 | 10,344 |
| outside | 1,905 | 13,650 |

既存の広域面がない駅の代表点をローカルの .data/n03-simplified.geojson の東京都の面と照合すると、区外の追加候補は **48駅**。これは対象駅の増分の目安。周辺の15分圏で面が消える場合があり、広域面数を単純に1,329に固定しない。新旧の wideIds、実際の面、omittedWide を別々に比較する。

### 4.1　取引原本がない現環境での生成手順

1. `scripts/prepare-data.ts` は loadTradeInputs を呼ぶ。現環境には .data/trades/ がない。通常生成での原本検証を残し、今回の再集計用に明示指定の経路を用意する。例は `pnpm data:prepare --reuse-station-supplements`。これは**実装予定のオプション**。原本不足時の自動切替、原本の再取得、補完の全削除はしない。
2. 先に補完引継ぎのテストを追加。旧データと同じ駅・公的地点なら補完6項目を維持。件数・中央値が同じでも地点IDが入れ替わる場合、価格変更、駅の追加・削除、代表点変更、旧データ不正では発行前に失敗することを確認。wide と outside に旧統計を移さない。
3. 新経路は書込み前に旧 areas.geojson と points.geojson を読み、isAreasCollection と isPointsCollection で検証。S12・N02・N03・L01・L02 の既存の取得済み入力検証、選定、重複除去、buildZones は通常経路と共有する。旧 wide の有無から対象駅を復元しない。
4. 全 station のID集合・代表点・順位・乗降客数と、駅ごとの公的地点ID・価格・出典・座標・所属、件数と中央値を突合。並び順に依存しない。全駅一致したときだけ stationId で displayCount、displayMedian、tradeCount、tradeWindowQuarters、tradeEnd、tradeAdjustment を引き継ぐ。tradeCount > 0 の89駅と各値が旧版に一致することを確認。原本由来の中央値の再計算は通常経路に残し、引継ぎ時は旧値との一致を検証したとログに明記する。
5. 両経路とも既存の発行前検証と publishPair を通す。公的地点31,501件のID集合と価格は不変、station の7,507件と所属も不変。wide + outside は23,994件。各面の件数・L01/L02内訳・中央値を再計算し、所属先のない地点や対象外の広域面がないことを確認。変化した地点は移動元・移動先別に集計し、旧 wide → outside があれば調査する。

### 4.2　生成順序

- 配信を止めて上記経路で areas.geojson と points.geojson を一緒に生成する。取引原本が揃っていても、今回の範囲で従来の補完結果を変えない。
- 続けて `pnpm data:prepare-coastal-zones`。N03原本から data/coastal-zones.json を作り直す。areas の SHA-256 が変わるため内陸のみの変更でも必要。ハッシュだけの書換えは禁止。
- `pnpm verify` の build で scripts/compress-map-data.mjs が概要・詳細・圧縮ファイルと境界分類を再生成する。旧成果物のまま目視判定しない。追跡するデータ差分は areas、points、coastal-zones。railways.geojson は不変。途中失敗時は不整合な組を配信せず、今回生成した分だけを退避済みの一式から戻す。

## 5　説明文と画面テスト

1. `pnpm exec vitest run src/app/page.test.tsx`。概要と加工説明に「東京23区外の対象駅」「駅代表点が東京23区外」の趣旨が出ることを検証。旧文「東京都外の対象駅の広域駅圏」「駅が東京都以外にある場合」が残れば失敗させる。東京都外の非JR採用条件に関する既存の期待値は残す。
2. src/app/page.tsx の概要と加工説明、src/app/layout.tsx の description、README.md 冒頭と集計手順を更新。scripts/prepare-data.ts の古い広域コメントも修正。東京都外の一括置換はしない。凡例の時間、価格帯、操作部は既存のまま。
3. e2e/map.pw.ts の「駅Sの広域駅圏へ一覧と詳細から切り替え、地点詳細から戻る」を維持する。固定データだけでは実データの生成漏れに気付けないので、次の実データ確認も行う。

## 6　frontend-design による実画面確認と完了報告

- 幅1440・768・390pxで、同じ中心・ズーム・端末倍率の変更前後を比較。全国付近 z4、詳細切替の前後 z7.9 / z8以上、拡大 z12 で描画完了を待つ。駅圏外の市境と都県境が同時に見える多摩西部と、集計変更の影響がない他県で比較する。
- 市境が地価の色分けや広域の破線を邪魔せず、拡大すれば追えること。県境・海岸の見え方を保つ。線が消える場合は幅、重なって濃い場合は不透明度を一つずつ調整し、全ズームで旧値より小さくする。決定値をテストと報告に反映。
- 立川・吉祥寺を検索し、一覧と詳細から広域へ切替。破線、塗り、選択、件数、中央値を生成データと照合。地点詳細から戻り15分圏へ復帰。新宿・四ツ谷に切り替えたときに広域の選択肢や前駅の強調が残らないこと。神奈川の既存広域駅、沿岸の海上非表示、全国に戻る操作も確認。狭い画面の説明文の欠けやコンソールエラーを確認する。
- 最終実行は `pnpm verify` → `pnpm test:e2e` → `git diff --check` → `git status --short`。報告には Red と Green の実測、確定した線幅と不透明度、広域対象の増減・省略駅・面数・地点数、89駅の補完一致、画面確認結果、未検証事項を記載する。
