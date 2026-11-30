"use client";

import { useState } from "react";

export interface ChartDay {
  day: string; // yyyy-mm-dd
  label: string; // "Sab, 28 Nov"
  sales: number | null;
  bills: number | null;
  unusual: boolean;
}

const H = 180;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;
const PAD_LEFT = 44;

function compact(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} rb`;
  return String(n);
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Daily sales bars for one month, with a hover tooltip. Days without data show no bar. */
export function DailySalesChart({ days }: { days: ChartDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...days.map((d) => d.sales ?? 0)));
  const ticks = [0, max / 2, max];
  const W = 720;
  const plotW = W - PAD_LEFT;
  const slot = plotW / days.length;
  const barW = Math.max(4, Math.min(18, slot - 4));
  const y = (v: number) => PAD_TOP + (H - PAD_TOP - PAD_BOTTOM) * (1 - v / max);
  const base = y(0);
  const h = hover === null ? null : days[hover];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Penjualan harian" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_LEFT} x2={W} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
            <text x={PAD_LEFT - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--chart-muted)">
              {compact(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const cx = PAD_LEFT + slot * i + slot / 2;
          const v = d.sales ?? 0;
          const top = y(v);
          const showLabel = i === 0 || (i + 1) % 5 === 0 || i === days.length - 1;
          return (
            <g key={d.day}>
              {d.sales !== null && v > 0 && (
                <path
                  d={`M${cx - barW / 2},${base} V${top + 4} q0,-4 4,-4 H${cx + barW / 2 - 4} q4,0 4,4 V${base} Z`}
                  fill="var(--series-1)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {d.unusual && d.sales !== null && (
                <text x={cx} y={top - 3} textAnchor="middle" fontSize={11} fill="var(--chart-muted)">
                  *
                </text>
              )}
              {showLabel && (
                <text x={cx} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--chart-muted)">
                  {Number(d.day.slice(8, 10))}
                </text>
              )}
              <rect
                x={PAD_LEFT + slot * i}
                y={0}
                width={slot}
                height={H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onTouchStart={() => setHover(i)}
              />
            </g>
          );
        })}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-0 rounded-md border border-neutral-200 bg-white px-3 py-2 text-xs shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
          style={{
            left: `${((PAD_LEFT + slot * (hover as number) + slot / 2) / W) * 100}%`,
            transform: (hover as number) > days.length / 2 ? "translateX(-105%)" : "translateX(5%)",
          }}
        >
          <div className="font-medium">{h.label}</div>
          {h.sales === null ? (
            <div className="text-neutral-500">Belum ada data</div>
          ) : (
            <>
              <div>Penjualan Rp{Math.round(h.sales).toLocaleString("id-ID")}</div>
              <div className="text-neutral-500">{h.bills ?? 0} bill</div>
              {h.unusual && <div className="text-neutral-500">Rata-rata per bill tidak biasa</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
