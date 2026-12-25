# 10　市区町村境界の濃さ、北海道本島から九州本島までの初期表示、海上の駅圏を非表示

**実装済み・以下は着手時の計画**　面と線はともに mapshaper で切り抜き、ビルド入力は data/coastal-zones.json に配置。　2026-12-25、調査時点 `87bbbf4`。単独作業。実装時は **tdd** と **frontend-design** を併用する。09の実装結果を前提とし、過去の設計案と現行コードが違うときは現行コードを確認する。

## 1　完成条件と着手前の準備

- 同じ都道府県内の市区町村境界を一段淡くする。県境と海岸の視認性、価格帯、駅圏の実線・広域駅圏の破線を保つ。
- 初回と「全国に戻る」で北海道・本州・四国・九州の各本島が収まる。沖縄や離島は初期範囲を広げる理由に含めず、検索・移動・選択は引き続き可能にする。
- **確定仕様**　15分圏・60分圏の海上部分では円の実線・破線と塗りを隠し、海色 #c8e6f3 を優先する。選択時の強調表示も同様。地価、駅の採用、距離、地点所属、統計は変更しない。
- 以下の数値は実装の初期案。変更前の画面を残し、同じ端末・座標・ズームで比較して調整する。新しい設定UIや地図ラベルは追加しない。

1. `git status --short --branch`、AGENTS.md、README.md、package.json を確認。両スキルの利用を伝え、各 SKILL.md とデザインの関連確認項目を読む。コードを書く前に `node_modules/next/dist/docs/01-app/` 配下の `01-getting-started/05-server-and-client-components.md` と `03-api-reference/03-file-conventions/public-folder.md`、配信設定変更時は headers のガイドも読む。
2. Node 24.22.1、pnpm 11.9.0。最初に `pnpm build`、`pnpm test:e2e` で既存状態を記録。配信元の `sha256sum public/data/2026/{areas,points,railways}.geojson` と初回の転送量を保存。取引原本に依存する `pnpm data:prepare` は今回実行しない。
3. §2 → §3 → §4 の順。各節のテストを一つずつ追加し、対象だけ実行して期待と実際の差を記録（Red）。最小変更後に同じコマンドで Green を確認し、重複を整理して関連テストを再実行（Refactor）。環境・import エラーは Red に数えない。現状維持の確認は最初から成功してよい。

## 2　テクニカルキーポイント　市区町村境界だけを淡くする

対象は `src/app/map-layers.ts` の buildMapStyle と同階層の `map-layers.test.ts`。

1. **Red**　`pnpm exec vitest run src/app/map-layers.test.ts`。IDでレイヤーを探し、areas-outline の filter が municipal、line-opacity が 0.72、prefecture-outline は 0.9 のままと検証。現状は両方 0.9。既存の線幅テストを残す。
2. **Green**　areas-outline の line-opacity だけを 0.9 → 0.72 にする。色相 #5b6b66 と z4/8/12 の幅 0.16/0.55/1.1 px を保つ。県境は同色、幅 0.2/0.7/1.4 px。背景や面の透明度には触れない。
3. **確認**　`src/lib/land-price/borders.ts` の markBorders は同県の一致する共有辺を両側に記録する。重ね描きで差が小さければ実画面で微調整し、テスト値も根拠とともに確定する。概要と詳細で一致しない辺が県境側に残る既存制約を記録。分類ロジックの全面変更は対象外。

## 3　テクニカルキーポイント　固定ズームを指定せず表示範囲を合わせる

1. **Red**　同じテストファイルで INITIAL_BOUNDS の西南・東北を分解。西端は 129〜129.5、南端は 30.7〜30.95、東端は 145.85〜146.3、北端は 45.55〜45.9 の範囲に入ることを確認。各本島が入るだけのテストでは現行の広すぎる範囲も通る。旧値は [[122.5,24],[146.5,45.8]]。
2. **Green**　`src/app/map-layers.ts` の INITIAL_BOUNDS を **[[129.3,30.8],[146.1,45.7]]** にする案。順序は [[西端の経度,南端の緯度],[東端の経度,北端の緯度]]（日本の経緯度はすべて正）。`src/app/land-price-map.tsx` の new Map の bounds と fitJapan の fitBounds は既に同じ定数を使う。padding 20、resize 後の復帰、選択解除、動きの軽減を維持。useState(5) は表示範囲の指定箇所ではない。maxBounds、選択時の bbox、地点移動、詳細取得の z8 閾値も変えない。
3. **E2E の追随**　`e2e/map.pw.ts` の「選択せずに拡大しても…」は旧中心を含む矩形 [133,33,136,38] と 134-35 を固定している。新中心は概ね [137.7,38.6]。詳細を例として [136,37,139,40]、概要を [136,37,136.1,37.1]、bbox を詳細と同じに変更。期待パスは detailKey(bbox) で確認。概要は中心を含まず詳細だけが含み、選択前の拡大で1回取得し中央クリックで T駅が開く検証を保つ。他の固定座標・回数も確認する。
4. **復帰の確認**　初期の地図と、駅を選択して「全国に戻る」を押した後の地図を同じ画面寸法で比較。動きを軽減し描画完了を待つ。宗谷岬・根室半島・長崎県の九州本島西端・佐多岬が操作部や凡例で欠けないこと。画面比率によって範囲外の島が見えてもよい。

## 4　テクニカルキーポイント　海上の円と塗りを隠す

**ユーザー確認済み**　海に張り出した駅圏は海岸で途切れ、海側には背景の海色が見える。線を上に引くだけでは未達。通常時・選択時・詳細の取得前後とも同じ。海岸に沿って駅圏の実線・破線や太い選択線が新たに生じることも避ける。

**実装上の判断**　隠した駅圏は海上でクリック・ホバーの対象から外す。海上の橋を通る鉄道、独立した地点マーカー、陸上の飛び地・島は維持する。沖合を含む元の距離判定、価格計算、一覧、選択時の移動範囲は維持する。

### 4.1　表示用の面と線を分ける理由

- 海色は buildMapStyle の background。駅圏の形状を陸上に限定すれば、海上で背景色が見える。上から不透明な水色を重ねると鉄道まで消え、下にある駅圏が queryRenderedFeatures に残る。
- jr-zones.ts の outside は既に駅圏を difference で切り抜いた自治体。これを陸地とみなすと陸上の駅圏まで消える。borderFeatures の prefecture も県境・海岸・切り抜き辺を含むので海陸判定には使えない。
- **塗り用の面**は元の駅圏と陸地の共通部分。**輪郭用の線**は元の駅圏の各リングを線にして陸地内に残った区間。面の共通部分をそのまま line で描くと海岸に円の色で余分な閉じ線が出る。選択時にも面と線を使い分ける。
- station は jr-zones.ts の StationAreaFeature、collections.ts の isAreasCollection、area-details.ts の readDetails で Polygon に限定。陸上部分は複数の島に分かれ得る。元の geometry はそのまま保持し、別に表示用 MultiPolygon と MultiLineString を持つ。原データの型制約を緩めない。

### 4.2　テストから着手する順序

1. **面の Red**　新規案 `src/lib/land-price/coastal-zones.test.ts` を `pnpm exec vitest run src/lib/land-price/coastal-zones.test.ts` で実行。陸 [0,0,4,4]、駅圏 [3,1,5,3] の矩形で (3.5,2) は含み (4.5,2) は含まない。元の駅圏を返すだけでは失敗する。まず polygon-clipping の intersection で通す。
2. **線の Red**　同じ入力で上辺・下辺は x=4 で止まり、西辺は残る。東辺は消え、(4,2) を通る縦線もない。陸側に残る元の輪郭の総延長は4。線の向きや分割数は固定しない。両端が海で中間だけが島を通る線分も追加し、頂点だけの判定を防ぐ。
3. **形状の境界例**　内陸は元と同じ、全域海上は描画なし、陸が円に完全に含まれる場合は塗りのみ、複数の島は別々の面、隣接自治体の共有辺は表示しない。wide の穴・複数面、接点だけの交差、島と本土の間の海も検証。station と wide を同じ stationId で用意し areaId 別に結果を確認。
4. **連携の Red**　配信用データから MapLibre に渡す Feature を作る純関数をテスト。通常・選択の両方で海側の面と元の円周が消え、内陸・outside・地点の既存表示が残ること。空の表示結果を元の円に戻す誤り、詳細反映後だけ元の円が復活する誤りを検出する。

### 4.3　ビルド用データの作り方

1. 新規案 `scripts/prepare-coastal-zones.ts` と `pnpm data:prepare-coastal-zones`。調査時に `.data/N03-20260101_GML.zip` と `.data/n03-simplified.geojson` が存在。後者で試作し、再生成時は scripts/source-files.ts の N03_ZIP、verifySha と scripts/prepare-data.ts の N03 展開・簡略化手順（0.5%、keep-shapes、自治体別 dissolve、clean、精度0.0001）を再利用する。駅圏を引く前の形状を使う。
2. mapshaper で自治体属性を外して全国を dissolve し、共有する行政界を消す。外周ごとに島を残す。海だけを対象とするため閉じた内水面の穴は埋める案。海に開いた湾や海峡を埋めない。N03 は行政区域由来の概略線なので、内陸の隙間、港湾、埋立地、湖岸を試作で確認する。
3. 同梱の areas.geojson から station・wide を抽出。面は polygon-clipping、線は元の各リングを LineString に変換して mapshaper の線クリップを使う案。areaId を保持し、分割片を同じ ID にまとめる。全国の全頂点を毎駅走査しないよう bbox で候補を絞るか、一括で処理する。純粋に内陸の圏には追加データ不要。空・接点と演算例外を区別し、例外は areaId 付きで生成を止める。
4. `public/data/2026/coastal-zones.json` をビルド入力として同梱する案。元の areas.geojson のハッシュ、版、areaId 別の表示結果を保存。元データとの不一致・重複・未知 ID・不正座標はビルドエラー。README に出典、再生成コマンド、駅圏変更時の再生成、概略線の制約を記載。通常の dev/build は原本・外部APIなしで動かす。
5. `scripts/compress-map-data.mjs` で該当する区域のみに `coastalDisplay: { fill: MultiPolygon | null, outline: MultiLineString | null }` を付ける案。属性の省略は既存表示、明示的な null はその面または線を描かない意味。元の geometry、bbox、properties は保持。**対象区域だけ**概要に元形状と表示結果を入れ fullResolution: true とし、chunks へ追加する前に分岐。既存 createAreaLoader は fullResolution を詳細更新から除外する。ほかの区域は現行の遅延取得を継続。初回サイズと処理時間を比較し、増分が大きければ概要・詳細の双方に表示結果を持たせて同時更新する設計に見直す。
6. area-details.ts の OverviewArea と hasBounds 付近で追加属性を検証。validGeometry、validPosition を使い、形状種別・閉環・線ごとに2点以上・対象 kind・fullResolution を確認。旧概要がキャッシュから返らないよう DATA_URL の概要用バージョンを更新。原本・地点の版を不用意に変更しない。

### 4.4　MapLibre への接続と回帰防止

1. `src/app/land-price-map.tsx` の areas 用 setData と updateSelectionSource に共通の変換処理を使う。沿岸の面は従来の areaId、kind、displayCount、displayMedian を維持。輪郭は一意な別 ID（例 zone-outline:元のareaId）で追加。通常の未加工面と加工面を重ねて送らない。元の geometry は検索と移動用に保持。選択が地点の場合は従来の Point を維持する。
2. `src/app/map-layers.ts` で沿岸面に識別用属性を付け、station-outline と wide-outline は加工済みの面を除外し、対応する輪郭線を受け入れる。専用線は fill とクリック対象に入れない。selection-line も加工済みの面を除外し、選択用の線を描く。selection-fill は面だけ。fill の暗黙の縁取りが目立つ場合は加工済み面の fill-outline-color を透明にする。既存色・破線・ズーム補間・鉄道の順は維持。
3. map-layers.test.ts で各フィルターの対象を検証。queryRenderedFeatures の対象4層と優先順、mouseenter/leave はそのまま使えることを実画面でも確認。海上の空白クリックは既存の setSelection(null) と同じ。選択中の地図で他の地点・駅圏に当たらない位置を使う。
4. `e2e/map.pw.ts` の stubAreas で沿岸と内陸を合成。海側に元の円がある座標をクリックしても開かず、陸側で同じ駅を選べること。選択後も海上に色が出ず、詳細取得操作や全国復帰後も維持。fullResolution の対象を詳細スタブの期待一覧からも除外する。既存の本番テストでは初回取得を概要と鉄道の2件に維持。追加の JSON はブラウザから取得しない。

## 5　完了判定と報告

- `pnpm verify`（format:check、lint、型、Vitest、build）→ `pnpm test:e2e`。Playwright は port 3100 の pnpm start を使う。E2E の Red/Green でもアプリ変更後は再ビルドする。対象例は `pnpm exec playwright test e2e/map.pw.ts -g '全国|選択せずに拡大|本番の圧縮|海上'`。
- 実ブラウザで 1440×900、768×1024、390×844。初回 → 沿岸駅選択 → 拡大 → 地点選択 → 全国復帰を通す。市境と県境の濃さを z8/12 で比較。沿岸は東京湾・神戸港・長崎港などから実際に海を横切る圏を選ぶ。通常・広域・選択中と周囲の詳細取得前後を同じ中心で撮影。
- **目視と画素の確認**　鉄道・点・境界のない海上で、元の円の内側と外側が同じ海色 #c8e6f3。元の円周上の海にも実線・破線・選択線が残らない。陸側は従来の価格色で、輪郭が海岸で止まる。対岸の島に色が残り、海峡に色が漏れない。陸上に隙間、海岸に太い閉じ線、選択後の円の復活がないこと。
- 初回転送量の増分、同梱3ファイルのハッシュ不変、変更した値、比較画像、各テストの Red と Green、未確認事項を報告。最後に `git diff --check` と `git status --short`。生成した .br、原本、作業用画像はコミット対象に含めない。
