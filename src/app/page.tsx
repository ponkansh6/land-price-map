import { LandPriceMap } from "./land-price-map";

export default function Home() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
              <path fill="#13775e" d="M1 8 11 4v23L1 31zM23 8l10-4v23l-10 4z" />
              <path fill="#69b69b" d="M11 4l12 4v23l-12-4z" />
              <path
                fill="#173d36"
                stroke="white"
                strokeWidth="1.6"
                d="M17 22c-2-3-8-8-8-13a8 8 0 1 1 16 0c0 5-6 10-8 13Z"
              />
              <circle cx="17" cy="9" r="3" fill="white" />
            </svg>
            <h1>地価マップ</h1>
            <span className="edition">2026年</span>
            <p className="subtitle">駅からの距離で住宅地の価格を比較</p>
          </div>
          <a className="source-link" href="#sources">
            出典・加工
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M4 6l4 4 4-4" />
            </svg>
          </a>
        </div>
      </header>
      <main className="app-main">
        <LandPriceMap />
      </main>
      <footer className="app-footer" id="sources">
        <div className="footer-inner">
          <p className="footer-title">出典・加工</p>
          <p className="footer-scope">
            JR上位1,000駅と条件を満たす私鉄・地下鉄などの駅を対象に、徒歩15分圏と広域駅圏（15分超〜60分）の地価を表示します。東京23区内の駅と、半径4.8km以内に他の対象駅が15駅以上ある駅は、徒歩15分圏のみを表示します。駅圏外は市区町村別に集計します。
          </p>
          <ul className="footer-list">
            <li>
              出典:{" "}
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-S12-2024.html"
                target="_blank"
                rel="noreferrer"
              >
                国土交通省 国土数値情報 駅別乗降客数データ（S12・2024年度）
              </a>
              ・
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html"
                target="_blank"
                rel="noreferrer"
              >
                鉄道データ（N02・2025年度版）
              </a>
              ・
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L01-2026.html"
                target="_blank"
                rel="noreferrer"
              >
                地価公示データ（L01-2026）
              </a>
              ・
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L02-2026.html"
                target="_blank"
                rel="noreferrer"
              >
                都道府県地価調査データ（L02-2026）
              </a>
              ・
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html"
                target="_blank"
                rel="noreferrer"
              >
                行政区域データ（N03-2026）
              </a>
              （国土交通省、2026年取得）
            </li>
            <li>
              出典:{" "}
              <a href="https://www.reinfolib.mlit.go.jp/" target="_blank" rel="noreferrer">
                国土交通省 不動産情報ライブラリ
              </a>
              （不動産取引価格情報、2021年第3四半期〜2026年第2四半期の宅地（土地）・住宅地）・
              <a href="https://nlftp.mlit.go.jp/isj/" target="_blank" rel="noreferrer">
                国土交通省 位置参照情報（大字・町丁目レベル、2024年）
              </a>
            </li>
            <li>
              加工:
              2024年度乗降客数（人/日）の公表値を本アプリで集計し、JR上位1,000駅を対象にしました。東京都外の非JR駅のうち、JRと同じ駅グループを除き、地図に描かれている路線が乗り入れる駅はJR1,000位、その他はJR800位の乗降客数を超える駅が候補です。JR上位1,000駅のうち東京都外の駅から1.2km以内にある候補は除外します。神奈川県の候補は4.8km以内が除外対象です。ただし、地図に描かれている路線が乗り入れ、乗降客数が最寄りの対象JR駅（東京都外）より多い候補は残します。駅代表点から直線1.2km以内の住宅地地点を最寄り駅へ一意に割り当て駅ごとに中央値を集計します。駅代表点が東京23区外にあり、半径4.8km以内に他の対象駅が15駅未満の場合は、1.2km超〜4.8km（徒歩15分超〜60分相当）の広域駅圏も集計します（県境を越えて割り当てることがあります）。順位は対象駅全体の乗降客数順です。どちらにも入らない地点は所在する市区町村（行政区単位）ごとに駅圏外の中央値を集計しています。割当は駅圏、広域駅圏、駅圏外の順に優先し、各段階では最短距離の駅を選びます。市区町村の面はN03を簡略化し駅圏と広域駅圏を切り抜いて表示しています。表示境界は概略で、地点の所属は駅からの直線距離で判定しています。公示1月1日・基準地7月1日の評価日を併記し、共通地点は公示を採用しています。駅の追加・削除に合わせて全対象駅で補完を再計算し、317駅で参考値を表示しています。補完時は公的地点が2地点以下の駅圏で、直近3年（不足する場合は5年）の住宅地の土地取引を町の代表点で位置推定して一意に割り当て、公的地点と合わせて3件以上になる場合に限り参考中央値として表示します。取引価格情報は本アプリで独自に位置推定・集計したもので、適用した補正は各駅の詳細に表示します。
            </li>
            <li>
              徒歩15分圏と広域駅圏で、取引補完後も0件でもとの距離帯に住宅地の公的地点がある場合は、同じ距離帯で価格のある隣接駅圏のうち、境界を最も長く共有する駅圏に統合して表示します。該当する隣接駅圏がなければデータなしとします。
            </li>
            <li>
              駅圏外の住宅地データが0件の市区町村（行政区単位）では、飛び地を含め、ひと続きの土地ごとに面積を判定します。0.2km²以下の土地は隣接する駅圏に統合して表示します。価格のある駅圏を優先し、共有する境界が最も長い駅圏を選びます。隣接駅圏がない土地は駅圏外に残します。
            </li>
            <li>
              ライセンス:{" "}
              <a
                href="https://creativecommons.org/licenses/by/4.0/deed.ja"
                target="_blank"
                rel="noreferrer"
              >
                CC BY 4.0
              </a>
              （出典表示により利用・加工可）
            </li>
            <li>
              主要鉄道はN02の線形状から延長を概算し、対象駅のある20km以上の路線を許容差5mで簡略化して表示しています。
              <a href="https://www.jametro.or.jp/subway/japan/">日本地下鉄協会の一覧</a>
              にある路線は、つくばエクスプレスと北総線を除き非表示です。
            </li>
            <li className="footer-note">
              直線1.2km・4.8kmは道路や勾配を考慮しない近似です。乗降客数は公表値の集計で、乗換重複や非公開・集計差があり得ます。中央値は住宅地の公示・調査地点の値（一部の駅圏は土地取引を含む参考値）で、査定額ではなく、駅周辺すべての土地価格や相場を保証するものではありません。
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
