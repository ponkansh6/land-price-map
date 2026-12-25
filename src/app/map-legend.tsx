"use client";

import { useEffect, useRef, useState } from "react";
import { NO_DATA_COLOR, NO_DATA_LABEL, PRICE_BANDS } from "@/lib/land-price/bands";

export function MapLegend({ title }: { title: string }) {
  const [open, setOpen] = useState(false);
  const legend = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) legend.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <section ref={legend} className="legend" aria-label="凡例">
      <div className="legend-header">
        <p className="legend-title">{title}</p>
        <button
          type="button"
          className="legend-toggle"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="legend-body"
        >
          {open ? "閉じる" : "凡例"}
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M3 6l5 5 5-5" />
          </svg>
        </button>
      </div>
      <div className="legend-scale">
        <span>万円/㎡</span>
        <ul className="legend-list">
          {PRICE_BANDS.map((band) => (
            <li key={band.min} style={{ borderColor: band.color }}>
              <span className="sr-only">{band.label}</span>
              <span aria-hidden="true">{band.min / 10000}</span>
            </li>
          ))}
        </ul>
        <span className="legend-empty">
          <span className="price-dot" style={{ backgroundColor: NO_DATA_COLOR }} />
          {NO_DATA_LABEL}
        </span>
      </div>
      <div id="legend-body" hidden={!open}>
        <ul className="legend-lines">
          <li>
            <span className="legend-line legend-rail" />
            その他の主要鉄道
          </li>
          <li>
            <span className="legend-line legend-express" />
            定期有料特急のある路線
          </li>
          <li>
            <span className="legend-line legend-shinkansen" />
            新幹線
          </li>
          <li>
            <span className="legend-line" />
            駅圏 15分以内
          </li>
          <li>
            <span className="legend-line legend-line-dashed" />
            広域駅圏 15分超〜60分
          </li>
          <li>
            <span className="legend-line legend-line-thin" />
            駅圏外 市区町村別
          </li>
        </ul>
        <p className="legend-note">
          主要鉄道は対象駅がある延長20km以上の路線です（地下鉄を除く）。有料特急が一部区間を走る場合も路線全体を太く表示します。表示境界は概略です。地点の所属は駅からの直線距離で判定しています。
        </p>
      </div>
    </section>
  );
}
