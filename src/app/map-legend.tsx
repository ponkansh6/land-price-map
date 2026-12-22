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
