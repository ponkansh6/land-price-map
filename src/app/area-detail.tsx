import type { OverviewArea } from "@/lib/land-price/area-details";
import type { LoadState } from "./use-map-data";
import type { AreaProperties } from "@/lib/land-price/jr-zones";
import type { PointFeature } from "@/lib/land-price/collections";
import { formatPrice } from "@/lib/land-price/bands";
function pointCountLabel(p: AreaProperties): string {
  return `${p.count}件（公示${p.l01Count}・基準地${p.l02Count}）`;
}
function tradePeriodLabel(p: AreaProperties): string {
  const years = p.tradeWindowQuarters === 12 ? "直近3年" : "直近5年";
  const [year, quarter] = [p.tradeEnd.slice(0, 4), p.tradeEnd.slice(5)];
  return `${years}（${year}年第${quarter}四半期まで）`;
}
function tradeAdjustmentLabel(p: AreaProperties): string {
  if (p.tradeAdjustment === "time") return "取引単価は地価公示の変動率で時点補正済み";
  if (p.tradeAdjustment === "time-level")
    return "取引単価は地価公示の変動率と価格水準の差で補正済み";
  return "過去の取引を時点補正なしで含みます";
}
function sourceLabel(source: "L01" | "L02"): string {
  return source === "L01" ? "地価公示" : "都道府県地価調査";
}
export function AreaDetail({
  detailHidden,
  detailRef,
  detailCloseRef,
  selectedArea,
  selectedPoint,
  selectedInner,
  selectedWide,
  selectedPoints,
  pointsState,
  setSelection,
  focusArea,
  selectPoint,
  loadPoints,
}: {
  detailHidden: boolean;
  detailRef: React.Ref<HTMLElement>;
  detailCloseRef: React.Ref<HTMLButtonElement>;
  selectedArea: OverviewArea;
  selectedPoint: PointFeature | null;
  selectedInner: OverviewArea | null;
  selectedWide: OverviewArea | null;
  selectedPoints: PointFeature[];
  pointsState: LoadState;
  setSelection: (s: { areaId: string; pointId: null } | null) => void;
  focusArea: (id: string) => void;
  selectPoint: (id: string) => void;
  loadPoints: () => void;
}) {
  return (
    <section hidden={detailHidden} ref={detailRef} className="detail-card" aria-label="区域の詳細">
      <div className="detail-card-head">
        <div>
          {selectedArea.properties.kind !== "outside" ? (
            <>
              <p className="detail-area-kicker">
                対象駅内{selectedArea.properties.rank}位 ・{" "}
                {selectedArea.properties.passengersPerDay.toLocaleString("ja-JP")}人/日（
                {selectedArea.properties.passengerYear}年度）
              </p>
              <h2 className="detail-area-name">
                {selectedArea.properties.stationName}駅
                {selectedArea.properties.kind === "wide" ? "（広域駅圏）" : ""}
              </h2>
            </>
          ) : (
            <>
              <h2 className="detail-area-name">{selectedArea.properties.name}</h2>
            </>
          )}
        </div>
        <button
          ref={detailCloseRef}
          type="button"
          className="btn btn-ghost"
          onClick={() => setSelection(null)}
          aria-label="選択を解除"
        >
          選択解除
        </button>
      </div>
      {selectedPoint && (
        <div className="point-detail">
          <div className="point-detail-head">
            <p className="point-detail-label">地点の詳細</p>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                setSelection({
                  areaId: selectedArea.properties.areaId,
                  pointId: null,
                })
              }
            >
              区域の詳細に戻る
            </button>
          </div>
          <p className="point-detail-price">{formatPrice(selectedPoint.properties.price)}</p>
          <p className="point-detail-address">{selectedPoint.properties.address}</p>
          <dl className="point-detail-meta">
            <div>
              <dt>出典</dt>
              <dd>{sourceLabel(selectedPoint.properties.source)}</dd>
            </div>
            <div>
              <dt>評価日</dt>
              <dd>{selectedPoint.properties.valuationDate}</dd>
            </div>
          </dl>
        </div>
      )}
      {selectedArea.properties.kind !== "outside" && (selectedWide || selectedInner) && (
        <div className="band-switch" role="group" aria-label="距離帯の切替">
          <button
            type="button"
            className={`btn btn-secondary ${selectedArea.properties.kind === "station" ? "is-active" : ""}`}
            aria-pressed={selectedArea.properties.kind === "station"}
            aria-label={`${selectedArea.properties.stationName}駅 15分以内`}
            onClick={() =>
              focusArea(
                selectedArea.properties.kind === "station"
                  ? selectedArea.properties.areaId
                  : selectedInner!.properties.areaId,
              )
            }
          >
            15分以内
          </button>
          <button
            type="button"
            className={`btn btn-secondary ${selectedArea.properties.kind === "wide" ? "is-active" : ""}`}
            aria-pressed={selectedArea.properties.kind === "wide"}
            aria-label={`${selectedArea.properties.stationName}駅 15分超〜60分`}
            onClick={() =>
              focusArea(
                selectedArea.properties.kind === "wide"
                  ? selectedArea.properties.areaId
                  : selectedWide!.properties.areaId,
              )
            }
          >
            15分超〜60分
          </button>
        </div>
      )}
      <dl className="detail-stats">
        <div className="detail-stat">
          <dt>
            {selectedArea.properties.tradeCount > 0
              ? "参考中央値"
              : selectedArea.properties.kind === "outside"
                ? "駅圏外の住宅地中央値"
                : selectedArea.properties.kind === "wide"
                  ? "広域駅圏の住宅地中央値"
                  : "住宅地中央値"}
          </dt>
          <dd>
            {selectedArea.properties.displayMedian === null
              ? selectedArea.properties.kind === "outside"
                ? "駅圏外の住宅地データなし"
                : selectedArea.properties.kind === "wide"
                  ? "広域駅圏の住宅地データなし"
                  : "住宅地データなし"
              : formatPrice(selectedArea.properties.displayMedian)}
          </dd>
        </div>
        <div className="detail-stat">
          <dt>{selectedArea.properties.tradeCount > 0 ? "内訳" : "地点数"}</dt>
          <dd>
            {selectedArea.properties.tradeCount > 0
              ? selectedArea.properties.count === 0
                ? `公示・基準地なし・取引${selectedArea.properties.tradeCount}件`
                : `公示${selectedArea.properties.l01Count}地点・基準地${selectedArea.properties.l02Count}地点・取引${selectedArea.properties.tradeCount}件`
              : pointCountLabel(selectedArea.properties)}
          </dd>
        </div>
      </dl>
      {selectedArea.properties.tradeCount > 0 && (
        <>
          <p className="detail-note">
            {selectedArea.properties.count === 0
              ? "公示・基準地のみ: なし"
              : `公示・基準地のみ: ${formatPrice(selectedArea.properties.median!)}`}
          </p>
          <p className="detail-note">
            公的地点が少ないため、{tradePeriodLabel(selectedArea.properties)}
            の住宅地の土地取引（宅地・土地）を含めた参考値です。
            {tradeAdjustmentLabel(selectedArea.properties)}
            。取引の位置は町名の代表点による近似で、取引は点表示されません。
          </p>
        </>
      )}
      {selectedArea.properties.tradeCount === 0 &&
        selectedArea.properties.count > 0 &&
        selectedArea.properties.count <= 2 && <p className="detail-note">少数地点の参考値です。</p>}
      {selectedArea.properties.displayCount === 0 && (
        <p className="detail-note">
          {selectedArea.properties.kind === "outside"
            ? "この市区町村の駅圏外には、2026年の住宅地データはありません。"
            : selectedArea.properties.kind === "wide"
              ? "この駅の広域駅圏（徒歩15分超〜60分相当）には、2026年の住宅地データはありません。"
              : "この駅の徒歩15分相当圏内に、2026年の住宅地データはありません。"}
        </p>
      )}

      {!selectedPoint && (
        <div className="point-list-wrap">
          <div className="point-list-head">
            <p className="point-list-title">公示・基準地</p>
            <p className="point-list-note">
              {pointsState === "loading"
                ? "読み込み中…"
                : pointsState === "error"
                  ? "地点データを取得できませんでした"
                  : `${selectedPoints.length}件`}
            </p>
          </div>
          {pointsState === "error" && (
            <button type="button" className="btn btn-secondary" onClick={() => void loadPoints()}>
              再試行
            </button>
          )}
          {selectedPoints.length > 0 && (
            <ul key={selectedArea.properties.areaId} className="point-list">
              {selectedPoints.map((p) => (
                <li key={p.properties.id}>
                  <button
                    type="button"
                    className="point-item"
                    onClick={() => selectPoint(p.properties.id)}
                  >
                    <span className="point-item-price">{formatPrice(p.properties.price)}</span>
                    <span className="point-item-address">{p.properties.address}</span>
                    <span className="point-item-meta">
                      {sourceLabel(p.properties.source)}・{p.properties.valuationDate}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
