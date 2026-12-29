# 18　駅圏内で途切れる都道府県境を控えめに補う

**実装前の計画**　2026-12-29、基準 e1a99c0 と作業ツリー。実装担当は単独で **tdd** と **frontend-design** を併用する。色・幅・不透明度は初期案。最終値は第6節の実画面で決める。

## 1　利用者から見たゴール

県境を越えて広がる駅圏で「この駅圏のどこまでが隣の都道府県か」を追えるようにする。地価の色と駅圏のまとまりを主役に保つ。ここでいう県境には都・道・府の境界も含む。

- 全国の徒歩15分圏（station）と広域駅圏（wide）に隠れた県境を、既存の県境に続く細く淡い実線で描く。統合・取引補完・価格なしの駅圏にも同じ規則を適用する。低倍率で都市部に網目を作らず、拡大すると境界を追えるようにする。
- 駅圏外（outside）の県境、市区町村境、海岸、駅圏の実線・破線、鉄道、地点、選択色と凡例は維持する。県境で区域を分割しない。県境の真上でも元と同じ区域を選べ、駅名・価格・件数・地点の所属が変わらない。
- 対象は既存の行政区域データで確認できる共有境界。海上への延長、行政界の精密化、県名ラベル、表示スイッチ、外部タイル、地価の再集計は範囲外。データの欠落を直線で推測して結ばない。

## 2　原因と事前確認

[計画11](11-municipal-borders-and-tokyo-wide-zones.md) と [計画12](12-prefecture-borders-and-jr-top1000.md) の実装を前提にする。

1. `scripts/prepare-data.ts` は N03 を簡略化し、`parseMunicipalities` で自治体面を作る。`src/lib/land-price/municipalities.ts` の `cutMunicipalities` で駅圏をくり抜く。
2. `scripts/compress-map-data.mjs` は統合や沿岸補正を経て概要と詳細の面を作る。`src/lib/land-price/borders.ts` の `markBorders` は outside 同士の共有辺だけを調べ、市区町村コード先頭2桁が異なる辺を両側の prefectural 配列に格納する。`borderFeatures` はその辺番号を線に戻す。
3. `src/app/map-layers.ts` では既に prefecture-outline が駅圏の塗りより上にある。くり抜き後の県境には駅圏内の頂点が残っていない。描画順の変更や線幅の増加だけでは復元できない。駅圏外の辺番号に駅圏内の線を混ぜることもできない。
4. 今回は**くり抜き前に県境線を保存し、配信用データ生成時に実際の駅圏の塗り面と交わる区間だけを取り出す**。地図側は線を描くだけにする。既存の駅圏外の県境を全国再描画すると二重線や太さの変化が出るので避ける。

### 実データの検査候補

ローカルの `.data/n03-simplified.geojson` から異なる都道府県の共有辺を取り、その中点が `public/data/2026/area-overview.geojson` の表示面内に入る例を確認した。座標は経度、緯度の順。中点だけでも徒歩15分圏67区域、広域162区域に該当した。両端や中点が圏外の通過線もあるため、この数は完成件数の期待値に使わない。

|場所|区域ID|県境上の候補点|確認すること|
|---|---|---|---|
|町田|station:004387|139.4369, 35.54575|東京・神奈川の線が徒歩圏内でも続く|
|町田|wide:004387|139.45345, 35.5316|同じ駅の広域でも補線が出る|
|浦安|station:003875|139.88675, 35.66365|東京・千葉の川沿いで駅圏を分断して見せない|
|川口|wide:003086|139.72335, 35.789|埼玉・東京の広域、既存の破線と区別できる|
|山崎|station:006329|135.6769, 34.89525|京都・大阪でも同じ規則で描く|

これらはテスト用。製品で駅名・駅ID・県コードの個別分岐を作らない。詳細形状でも参照点が内側か確認し、端に近すぎる場合は同じ共有線上の安定した内点を記録する。

## 3　着手時の準備と設計

- `git status --short` と `git rev-parse --short HEAD` を記録し、他作業の変更を保持する。AGENTS.md、README のデータ準備・出典・検証手順、コードを書く前に `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md` を読む。
- `~/.codex/skills/tdd/SKILL.md`、`~/.codex/skills/frontend-design/SKILL.md`、後者の `references/anti-slop.md` の局所修正・仕上げ項目を読む。地図以外のデザインは変えない。[計画14](14-zoom-dependent-area-geometry.md) の詳細切替、[計画15](15-tile-overlap-investigation.md) の不透明色、[計画17](17-area-source-simplification.md) の areas.tolerance = 0 を維持する。
- 本番ビルドの変更前スクリーンショット、区域数、入力ファイルのハッシュ、概要・詳細の圧縮サイズと初期描画時間を保存する。比較は同じ画面寸法・中心・倍率・DPRで行う。比較用の控えと計測用ファイルは `.tmp/` に置き、追跡原本を上書きしない。
- 以下のファイル名・フィールド名は新設案。既存の同等機能があれば利用する。生成専用の Node.js、mapshaper、ファイル読み込み処理をクライアント側から import しない。

### データの流れ

|段階|入力と出力|実装上の注意|
|---|---|---|
|原本更新時|N03 → `data/prefecture-lines.json`（新規・Git管理）|くり抜き前の県境を一度だけ抽出する。データ更新用の専用コマンドを用意する|
|開発・本番ビルド|県境線と概要・詳細の表示面 → 交差区間|既存の area-overview と area-detail に必要な線だけを追加する|
|初期表示|概要 → areas に面、既存境界、補線をまとめて登録|補線専用の kind と一意ID。新しい通信、独立した地図ソースは不要|
|z14以上・縮小|既存の `createAreaLoader` → 同じIDの線の形状を更新・復元|面と線を同じ updateData に含める。詳細待ち・失敗時は概要のまま|

## 4　実装手順とテクニカルキーポイント

### A　くり抜き前の県境を確保する

1. `scripts/prepare-prefecture-lines.mjs` と `pnpm data:prepare-prefecture-lines` を追加する。`scripts/source-files.ts` と `scripts/prepare-coastal-zones.mjs` の verifySha、unzipFlat、N03_ZIP の使い方を確認する。`scripts/prepare-data.ts` と同じ N03-20260101、0.5% keep-shapes、N03_007 で dissolve、clean only-arcs、snap-interval と precision は 0.0001 を使う。できれば既存の N03 作成手順を小さな共通関数に切り出し、出力が変わらないことを確認する。初回は既存の同一年度の簡略化済み入力と照合する。地価や取引データの準備処理は走らせない。
2. `parseMunicipalities` で5桁の文字列コードと面を検証する。Polygon、MultiPolygon の全リングをたどる。両端を向きに依存しないキーにして所有自治体を集め、別の都道府県の2自治体が共有する**長さのある辺**だけを1回出す。既存の `markBorders` を仮の outside 面に適用する案でもよいが、両側に記録されるため逆向き重複を必ず除く。元の outside 配列を書き換えない。
3. 同一自治体、県内市境、片側だけの海岸・島の外周、点接触、長さゼロは除く。飛び地や穴の周囲に別県の所有辺がある場合は残す。片側だけ途中頂点を持つ共有辺は N03 の共有弧または同一直線上の端点で分割して照合する。近接した川岸を距離だけで結ばない。所有者が曖昧な辺は件数と位置を調査する。
4. 県の組ごとに隣接する辺をつなぎ、分岐や三県境で止める。向き・並びを安定させ、再生成で差分が出ないことを確認する。出典年度・入力ハッシュ・線座標を保存する。生データ全体は追加しない。README にコマンド、更新順、既存N03の加工である旨を記載する。
5. `.data/` は未追跡。通常の `pnpm build` と `pnpm dev` は追跡した県境線だけを読み、原本ZIPやネット接続を要求しない。ファイル欠落・不正・空なら生成コマンドを示してビルドを失敗させる。既存の `data/coastal-zones.json` のハッシュ契約を変えない。

### B　表示面の内部にある区間を切り出す

1. 生成専用の純粋関数を `src/lib/land-price/prefecture-lines.ts` などに置く。`scripts/compress-map-data.mjs` の overview と fine が確定してから、それぞれの形状で処理する。細部の異なる面は両方計算し、同一形状は結果を再利用できる。
2. station と wide のみを対象にする。`displayFeatures` と同じく coastalDisplay があれば fill を使い、fill が null なら描画なし。通常面はその解像度の geometry。統合済みの塗り、島、穴を含める。元の半径円、駅の所在地、価格があるかどうかで切らない。outside と既存の municipal・prefectural の辺番号は変更しない。
3. 県境の各線分と表示面の外接矩形で候補を絞る。元線分を P(t) = A + t(B−A) とし、t=0,1 と外周・穴の全交点を集め、昇順に並べて同一点をまとめる。隣接する t の間の中点を `pointInGeometry` で判定し、内部の区間だけを元の向きで残す。両端が外にある通過線も拾う。既存の polygon-clipping は面演算用なので LineString をそのまま渡さない。
4. 接点だけなら出力なし。共線重複は両端で分割し、外周に沿うだけの区間は内部と区別して既存の縁取りを優先する。頂点を通るときの二重交点、並行線、閉環、極短区間、穴をまたぐ再接続をテストする。交点は一度計算した値を両側で共有し、出力前の粗い丸めを避ける。
5. 面同士が重なる場所では同じ元線分の t 区間を全候補で分割し、同一区間を複数回描かない。画面の手前順（station、wide）と安定したID順で所有先を決める。離れた部分は MultiLineString の別要素にする。駅圏外の県境との接続は特に確認する。簡略化で端がずれる場合は同じ県の組・同じ交差箇所と確認できる端点に限り補正し、海や別の分岐を横断する線を作らない。

### C　配信と詳細切替

- `src/lib/land-price/area-details.ts` の OverviewArea と詳細レコードに任意の `zonePrefectureLines?: number[][][]` を持たせる。既存の properties は変更しない。座標列は MultiLineString の coordinates。各線は異なる2点以上、各点は有限な経緯度であることを `hasBounds` と `readDetails` で検証する。旧データの未指定は許容する。
- **概要か詳細のどちらかに線がある区域だけ**、両方にフィールドを持たせる。片方だけ空なら明示的に [] を入れる。新規IDを updateData の update だけで追加できると仮定しない。既存の borderFeatures と同じく初期から空の MultiLineString を登録し、切替で空にも戻せることを実ブラウザで確かめる。
- `compress-map-data.mjs` の fine は overview の浅いコピーなので配列を共有したまま変更しない。線の差も詳細チャンクの差分判定に加える。面の座標が同じでも補線だけ異なる場合は既存の境界だけが変わる分岐と同様に fullResolution、detailKey、チャンクの順序を揃える。両方に線がない区域には追加データを持たせない。
- `src/lib/land-price/borders.ts` に補線用の変換関数を設ける。Feature の id は `zone-prefecture:<areaId>`、properties.kind は `zone-prefecture`。クリック用の properties.areaId は付けない。既存 borderFeatures の3要素の順序は維持する。
- `land-price-map.tsx` の初回 setData に補線を追加する。選択用 displayFeatures や一覧用 features に混ぜない。`area-loader.ts` の detailUpdates と縮小復元の双方で補線を更新する。municipal と prefectural が undefined のときの早期 return で補線を落とさない。面用 geometries キャッシュには線を入れない。更新の直列化、失敗時の再試行、破棄処理は維持する。
- `use-map-data.ts` の AREA_SUFFIX だけに例として `&zonePref=1` を追加し概要・詳細を同時更新する。互換性のある任意項目なので共通の SCHEMA_VERSION、地点、鉄道のURLは維持する。開発用 GeoJSON と本番 .br 展開後の内容が同じか確認する。

### D　地図の見せ方

`src/app/map-layers.ts` の station-fill の直後、最初の鉄道レイヤーの直前に線を1層追加する。駅圏の塗りより上、鉄道・行政界・駅圏輪郭・地点・選択より下に置く。

|設定|初期案|
|---|---|
|id / source / type|zone-prefecture-outline / areas / line|
|filter|kind が zone-prefecture のものだけ|
|色・線種|既存県境と同じ #5b6b66、実線。白縁なし、ぼかしなし、join は round、cap は butt|
|幅（CSS px）|z4 で0.20、z8 で0.55、z12 で1.0、z15 で1.2|
|不透明度|z4 で0.25、z8 で0.45、z12 で0.60、z15 で0.65|

幅と不透明度は既存と同じ linear の zoom 補間。既存県境は z4/8/12 で幅0.24/0.82/1.65、不透明度0.9のまま。広域の破線と混同するため新線を破線にしない。新線をクリック・ホバー対象や選択の強調には加えない。

## 5　tdd で進める順序

先にテスト候補を一覧化し、下表の1項目ずつ Red → Green → Refactor を回す。各回で対象テストだけ実行し、意図した不一致、最小変更後の成功、整理後の再成功を記録する。import 不足、原本欠落、古いビルド、タイムアウトは Red に数えない。

|順|最初に確認する観測結果|実装先・テスト先|
|---|---|---|
|1|左右の県が共有する逆向きの1辺が1本だけ出る。同県、海岸、点接触は0本。片側に中間頂点があっても全長が残る|A の抽出関数、prefecture-lines.test.ts|
|2|x=139.5、y=34〜37 の線と、x=139〜140、y=35〜36 の駅面から y=35〜36 のみ残る。両端は圏外|B の切り出し関数|
|3|同じ面に y=35.4〜35.6 を横断する穴を置き2区間になる。接線、共線、頂点通過、飛び地、fill=null、重複面を1例ずつ追加|同上。線の本数に加え端点と重複のない総延長を照合|
|4|概要だけ線あり、詳細だけ線あり、両方なし、旧形式、不正座標を区別する。既存の区域数・属性を保つ|area-loader.test.ts の readDetails 検査、borders.test.ts と生成結果|
|5|概要→詳細→概要→再拡大で同じIDの線が面と同期。失敗・再試行・高速往復でも古い線が残らない|area-loader.test.ts。updateData の中身と復帰後の表示を両方見る|
|6|補線のフィルター、上下関係、既存県境より細く淡いこと、既存設定の維持|map-layers.test.ts。既存テストの期待値を弱めない|
|7|実アプリの町田と山崎で線が見え、線上を押しても元の駅詳細が開く|e2e/prefecture-lines.pw.ts など。変更前の本番版で欠落を記録してから比較|

## 6　実画面での合否と提出内容

1. **描画検査**　Playwright の地図参照と待機は `e2e/tile-overlap.pw.ts` の captureMap、jump、waitIdle を参考にテスト内で完結させる。区域投入完了後、候補点を中央に置く。z12.5 と z14 で map.project した点の近傍に補線があることを queryRenderedFeatures で確認する。詳細応答と updateData 完了を待つ。東京以外の詳細ファイル名を東京に固定しない。
2. **見えていること**　描画順や透明度の誤りはヒット検査だけで見逃す。線以外の表示を同じにして補線の表示・非表示を比較し、県境上に沿った画素だけに差があり、隣の塗りの色が変わらないことを確認する。テスト後は表示を復元する。既存26点の検査は線を隠すため、通常画面の証拠も残す。
3. **操作**　通常表示で地点・鉄道・選択枠から離れた県境上をクリックする。線の両側の同一駅圏でも同じ区域ID・駅名・価格を確認する。駅圏外の県境、同県の市境、海岸、県境のない駅圏には補線が増えていないことを確認する。
4. **frontend-design の仕上げ**　390・768・1440px幅で全国、関東、関西を確認する。z4〜6 で線が地価分布を覆わず、z8〜10 で位置をたどれ、z12.5〜15 で塗りが同じ駅圏に見えること。明暗の違う価格帯で鉄道や選択枠と競合しないこと。13.99→14→13.99→14 で線の消失、二重線、端の飛び、空白、コンソールエラーがないこと。弱ければ不透明度、次に幅の順で一つずつ調整し、既存県境より控えめに保つ。画面で決めた最終値をテストと報告に反映する。
5. **配信・負荷**　新規原本を同じ入力で2回生成し一致を確認する。概要・詳細から追加項目だけを除いて既存面、価格、件数、統合先、選択IDが維持されたか比較する。形状が同じで線だけ更新するチャンクは別集計にする。追加された線の本数、対象区域数、圧縮サイズ差、初期表示と拡縮の所要時間を同条件で記録する。スマホ実機とブラウザの狭幅表示を区別する。

### 実行例

新規ファイル名は実装時の名前に合わせる。各反復では対象ファイル・テスト名に絞る。ビルド後の E2E は同時に複数起動しない。

```sh
pnpm exec vitest run src/lib/land-price/prefecture-lines.test.ts
pnpm exec vitest run src/lib/land-price/borders.test.ts src/app/area-loader.test.ts src/app/map-layers.test.ts
pnpm data:prepare-prefecture-lines
node scripts/compress-map-data.mjs --dev
pnpm verify
pnpm exec playwright test e2e/prefecture-lines.pw.ts e2e/tile-overlap.pw.ts e2e/zoom-geometry.pw.ts --workers=1
pnpm test:e2e --workers=1
git diff --check
git status --short
```

完了報告には変更ファイル、原本と再生成方法、Red/Green の結果、代表地点の変更前後、確定した線幅と不透明度、配信量と性能差、未確認箇所を含める。県境全域の精度を少数の画面検査だけで保証しない。
