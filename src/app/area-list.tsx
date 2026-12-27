import type { OverviewArea } from "@/lib/land-price/area-details";
import type { LoadState } from "./use-map-data";
import { bandForPrice, formatPrice, NO_DATA_COLOR } from "@/lib/land-price/bands";

export type ListKind = "station" | "outside";
export const PAGE_SIZE = 40;
export function AreaList({
  panelRef,
  panelOpen,
  closePanel,
  listKind,
  setListKind,
  query,
  setQuery,
  areasState,
  filteredAreas,
  loadAreas,
  limit,
  wideByStation,
  selectedAreaId,
  focusArea,
  moreRef,
  setLimit,
}: {
  panelRef: React.Ref<HTMLElement>;
  panelOpen: boolean;
  closePanel: () => void;
  listKind: ListKind;
  setListKind: (kind: ListKind) => void;
  query: string;
  setQuery: (q: string) => void;
  areasState: LoadState;
  filteredAreas: OverviewArea[];
  loadAreas: () => void;
  limit: number;
  wideByStation: Map<string, OverviewArea>;
  selectedAreaId: string | undefined;
  focusArea: (id: string) => void;
  moreRef: React.Ref<HTMLButtonElement>;
  setLimit: React.Dispatch<React.SetStateAction<number>>;
}) {
  return (
    <aside
      ref={panelRef}
      id="area-panel"
      role={panelOpen ? "dialog" : undefined}
      aria-modal={panelOpen || undefined}
      className={`detail-panel ${panelOpen ? "is-open" : ""}`}
      aria-label="駅・市区町村の一覧"
    >
      <div className="detail-header">
        <h2>エリアを探す</h2>
        <div className="detail-header-actions">
          {panelOpen && (
            <button
              type="button"
              className="btn btn-ghost panel-close"
              onClick={closePanel}
              aria-label="地図に戻る"
            >
              地図に戻る
            </button>
          )}
        </div>
      </div>

      <div className="area-kind-switch" role="group" aria-label="一覧の種類">
        <button
          type="button"
          className={`btn btn-secondary ${listKind === "station" ? "is-active" : ""}`}
          aria-pressed={listKind === "station"}
          onClick={() => {
            setListKind("station");
            setQuery("");
          }}
        >
          駅
        </button>
        <button
          type="button"
          className={`btn btn-secondary ${listKind === "outside" ? "is-active" : ""}`}
          aria-pressed={listKind === "outside"}
          onClick={() => {
            setListKind("outside");
            setQuery("");
          }}
        >
          市区町村（駅圏外）
        </button>
      </div>
      <div className="area-list-head">
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <label className="area-list-label" htmlFor="area-search">
          {listKind === "station" ? "駅名で絞り込み" : "市区町村名で絞り込み"}
        </label>
        <input
          type="search"
          id="area-search"
          className="area-select"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            listKind === "station"
              ? "駅名で検索（例：新宿）"
              : "市区町村名で検索（例：札幌市中央区）"
          }
        />
      </div>
      <div className="area-list-count">
        <span role="status">
          {areasState === "loading"
            ? "読み込み中…"
            : areasState === "error"
              ? "取得失敗"
              : `${filteredAreas.length.toLocaleString("ja-JP")}件`}
        </span>
        <span>{listKind === "station" ? "乗降客数順" : "市区町村コード順"}</span>
      </div>
      <div className="area-results">
        {areasState === "loading" && <div className="loading-rows" aria-hidden="true" />}
        {areasState === "error" && (
          <p className="detail-note">
            一覧を読み込めませんでした。{" "}
            <button type="button" className="status-pill-action" onClick={() => void loadAreas()}>
              再試行
            </button>
          </p>
        )}
        {areasState === "ready" && filteredAreas.length === 0 && (
          <p className="detail-note">
            {listKind === "station" ? "該当する駅がありません。" : "該当する市区町村がありません。"}
          </p>
        )}
        <ul className="area-list">
          {filteredAreas.slice(0, limit).map((a) => {
            const wide =
              a.properties.kind === "station"
                ? wideByStation.get(a.properties.stationId)
                : undefined;
            const bandButton = (area: OverviewArea) => {
              const p = area.properties;
              const stats = area.priceSource ?? p;
              const active = selectedAreaId === p.areaId;
              const distance = p.kind === "wide" ? "15分超〜60分" : "15分以内";
              const name = p.kind === "outside" ? p.name : `${p.stationName}駅 ${distance}`;
              return (
                <button
                  type="button"
                  className={`area-band-btn ${active ? "is-active" : ""}`}
                  aria-pressed={active}
                  aria-label={name}
                  aria-describedby={`price-${p.areaId}`}
                  onClick={() => focusArea(p.areaId)}
                >
                  <span className="area-item-name">
                    {p.kind === "station" && <span className="area-rank">{p.rank}</span>}
                    {p.kind === "outside" ? p.name : p.kind === "station" ? p.stationName : null}
                  </span>
                  {p.kind !== "outside" && <span className="area-band-label">{distance}</span>}
                  <span className="area-value" id={`price-${p.areaId}`}>
                    <span className="area-item-price">
                      <span
                        aria-hidden="true"
                        className="price-dot"
                        style={{
                          backgroundColor:
                            bandForPrice(stats.displayMedian)?.color ?? NO_DATA_COLOR,
                        }}
                      />
                      {formatPrice(stats.displayMedian)}
                    </span>
                    <span className="area-item-count">
                      {area.priceSource && "統合・"}
                      {stats.tradeCount > 0 && "参考・"}
                      {stats.displayCount}件
                    </span>
                  </span>
                </button>
              );
            };
            return (
              <li key={a.properties.areaId} className="area-item">
                {bandButton(a)}
                {wide && bandButton(wide)}
              </li>
            );
          })}
        </ul>
        {limit < filteredAreas.length && (
          <button
            type="button"
            ref={moreRef}
            className="btn btn-ghost"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
          >
            さらに表示
          </button>
        )}
      </div>
    </aside>
  );
}
