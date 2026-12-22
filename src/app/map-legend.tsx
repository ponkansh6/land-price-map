"use client";

import { useState } from "react";
import { NO_DATA_COLOR, NO_DATA_LABEL, PRICE_BANDS } from "@/lib/land-price/bands";

export function MapLegend({ title, hasSelection }: { title: string; hasSelection: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`legend ${open ? "is-open" : ""} ${hasSelection ? "has-selection" : ""}`}
      aria-label="凡例"
    >
      <div className="legend-header">
        <div>
          <p className="legend-title">{title}</p>
          <p className="legend-unit">万円/㎡</p>
        </div>
        <button
          type="button"
          className="legend-toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="legend-body"
        >
          {open ? "閉じる" : "凡例"}
        </button>
      </div>
      <div id="legend-body" className="legend-body">
        <ul className="legend-list">
          {PRICE_BANDS.map((band) => (
            <li key={band.label} className="legend-item">
              <span
                className="legend-swatch"
                style={{ backgroundColor: band.color }}
                aria-hidden="true"
              />
              <span className="legend-label">{band.label}</span>
            </li>
          ))}
          <li className="legend-item">
            <span
              className="legend-swatch"
              style={{ backgroundColor: NO_DATA_COLOR }}
              aria-hidden="true"
            />
            <span className="legend-label">{NO_DATA_LABEL}</span>
          </li>
        </ul>
        <ul className="legend-lines">
          <li className="legend-item">
            <span className="legend-line legend-line-solid" aria-hidden="true" />
            <span className="legend-label">駅圏 15分以内</span>
          </li>
          <li className="legend-item">
            <span className="legend-line legend-line-dashed" aria-hidden="true" />
            <span className="legend-label">広域駅圏 15分超〜45分以内</span>
          </li>
          <li className="legend-item">
            <span className="legend-line legend-line-thin" aria-hidden="true" />
            <span className="legend-label">駅圏外 市区町村別</span>
          </li>
        </ul>
        <p className="legend-note">表示境界は概略。地点の所属は駅からの直線距離で判定</p>
      </div>
      <div className="legend-bar" aria-hidden="true">
        {PRICE_BANDS.map((band) => (
          <span key={band.label} style={{ backgroundColor: band.color }} />
        ))}
        <span style={{ backgroundColor: NO_DATA_COLOR }} />
      </div>
    </div>
  );
}
