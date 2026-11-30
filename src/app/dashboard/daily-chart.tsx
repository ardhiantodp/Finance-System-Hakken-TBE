"use client";

import { useState } from "react";

export interface ChartDay {
  day: string; // yyyy-mm-dd
  label: string; // "Sab, 28 Nov"
  sales: number | null;
  bills: number | null;
  unusual: boolean;
  /** Same day number last month (null when that day does not exist or has no data). */
  prevLabel: string | null;
  prevSales: number | null;
}

const H = 230;
const PAD_TOP = 14;
const PAD_BOTTOM = 24;
const PAD_LEFT = 46;
const W = 760;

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

function rp(n: number) {
  return `Rp${Math.round(n).toLocaleString("id-ID")}`;
}

/** Rounded-top bar anchored to the baseline. */
function bar(x: number, w: number, top: number, base: number) {
  const r = Math.min(4, w / 2, base - top);
  return `M${x},${base} V${top + r} q0,-${r} ${r},-${r} H${x + w - r} q${r},0 ${r},${r} V${base} Z`;
}

/** Daily sales this month next to the same day last month, with a hover tooltip. */
export function DailySalesChart({ days, prevMonthName, monthName }: { days: ChartDay[]; prevMonthName: string; monthName: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...days.map((d) => Math.max(d.sales ?? 0, d.prevSales ?? 0))));
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];
  const slot = (W - PAD_LEFT) / days.length;
  const barW = Math.max(3, Math.min(10, (slot - 6) / 2));
  const y = (v: number) => PAD_TOP + (H - PAD_TOP - PAD_BOTTOM) * (1 - v / max);
  const base = y(0);
  const h = hover === null ? null : days[hover];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--series-1)" }} /> {monthName}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--series-2)" }} /> {prevMonthName} (tanggal sama)
        </span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Penjualan harian" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD_LEFT} x2={W} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={PAD_LEFT - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--chart-muted)" style={{ fontVariantNumeric: "tabular-nums" }}>
                {compact(t)}
              </text>
            </g>
          ))}
          {hover !== null && (
            <rect x={PAD_LEFT + slot * hover} y={PAD_TOP} width={slot} height={base - PAD_TOP} rx={4} fill="var(--chart-grid)" opacity={0.6} />
          )}
          {days.map((d, i) => {
            const x0 = PAD_LEFT + slot * i + slot / 2 - barW - 1;
            const showLabel = i === 0 || (i + 1) % 5 === 0 || i === days.length - 1;
            const dim = hover !== null && hover !== i ? 0.5 : 1;
            return (
              <g key={d.day} opacity={dim}>
                {d.prevSales !== null && d.prevSales > 0 && <path d={bar(x0 + barW + 2, barW, y(d.prevSales), base)} fill="var(--series-2)" />}
                {d.sales !== null && d.sales > 0 && <path d={bar(x0, barW, y(d.sales), base)} fill="var(--series-1)" />}
                {d.unusual && d.sales !== null && (
                  <text x={x0 + barW / 2} y={y(d.sales) - 4} textAnchor="middle" fontSize={11} fill="var(--chart-muted)">
                    *
                  </text>
                )}
                {showLabel && (
                  <text x={PAD_LEFT + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="var(--chart-muted)">
                    {Number(d.day.slice(8, 10))}
                  </text>
                )}
              </g>
            );
          })}
          {days.map((d, i) => (
            <rect
              key={`hit-${d.day}`}
              x={PAD_LEFT + slot * i}
              y={0}
              width={slot}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onTouchStart={() => setHover(i)}
            />
          ))}
        </svg>
        {h && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[170px] rounded-xl border border-line bg-surface px-3 py-2.5 text-xs shadow-lg"
            style={{
              left: `${((PAD_LEFT + slot * (hover as number) + slot / 2) / W) * 100}%`,
              transform: (hover as number) > days.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
            }}
          >
            <div className="mb-1.5 font-semibold">{h.label}</div>
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-sm" style={{ background: "var(--series-1)" }} /> Penjualan
              </span>
              <span className="font-medium tabular-nums">{h.sales === null ? "belum ada" : rp(h.sales)}</span>
            </div>
            {h.bills !== null && (
              <div className="flex justify-between gap-4 text-muted">
                <span className="pl-3.5">Bill</span>
                <span className="tabular-nums">{h.bills}</span>
              </div>
            )}
            {h.prevLabel && (
              <div className="mt-1 flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="h-2 w-2 rounded-sm" style={{ background: "var(--series-2)" }} /> {h.prevLabel}
                </span>
                <span className="tabular-nums">{h.prevSales === null ? "–" : rp(h.prevSales)}</span>
              </div>
            )}
            {h.unusual && <div className="mt-1.5 text-muted">* rata-rata per bill tidak biasa</div>}
          </div>
        )}
      </div>
    </div>
  );
}
