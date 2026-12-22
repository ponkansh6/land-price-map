import { LandPriceMap } from "./land-price-map";

export default function Home() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <p className="eyebrow">住宅地の地価を、全国で見比べる</p>
            <h1>地価マップ</h1>
            <p className="subtitle">2026年 地価公示・住宅地</p>
          </div>
        </div>
      </header>
      <main className="app-main">
        <LandPriceMap />
      </main>
      <footer className="app-footer">
        <div className="footer-inner">
          <p className="footer-title">出典・加工</p>
          <ul className="footer-list">
            <li>
              出典:{" "}
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L01-2026.html"
                target="_blank"
                rel="noreferrer"
              >
                国土交通省 国土数値情報 地価公示データ（L01-2026）
              </a>
              ・
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html"
                target="_blank"
                rel="noreferrer"
              >
                国土交通省 国土数値情報 行政区域データ（N03-2026）
              </a>
              （国土交通省、2026年取得）
            </li>
            <li>
              JR駅:{" "}
              <a
                href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html"
                target="_blank"
                rel="noreferrer"
              >
                国土交通省 国土数値情報 鉄道データ（N02・2025年度版）
              </a>
            </li>
            <li>
              加工:
              住宅地（L01_002=000）の地点を、JR駅から1.2km以内は最寄り駅別、圏外は市区町村別に中央値を集計。区域表示は平面投影して分割しています。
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
              背景地図:{" "}
              <a
                href="https://maps.gsi.go.jp/development/ichiran.html"
                target="_blank"
                rel="noreferrer"
              >
                国土地理院タイル（淡色地図）
              </a>
              （出典：国土地理院）
            </li>
            <li className="footer-note">
              徒歩15分圏は駅の代表位置からの直線1.2kmで近似し、道路や勾配は考慮していません。中央値は公示地点（標準地）の値で、区域内すべての土地価格を表すものではありません。
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
