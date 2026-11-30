/** Indonesian number and date formatting shared by the dashboard pages. */

const nf0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 237437723 -> "237.437.723" */
export function rupiah(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  const v = Math.round(n);
  return v < 0 ? `(${nf0.format(-v)})` : nf0.format(v);
}

/** 237437723 -> "Rp237,4 jt"; 1250000000 -> "Rp1,3 M" */
export function rupiahShort(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (a >= 1e9) return `${sign}Rp${nf1.format(a / 1e9)} M`;
  if (a >= 1e6) return `${sign}Rp${nf1.format(a / 1e6)} jt`;
  if (a >= 1e3) return `${sign}Rp${nf0.format(a / 1e3)} rb`;
  return `${sign}Rp${nf0.format(a)}`;
}

/** 0.3312 -> "33,1%" */
export function pct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  return `${nf1.format(n * 100)}%`;
}

/** 0.104 -> "+10,4%" */
export function signedPct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf1.format(Math.abs(n) * 100)}%`;
}

/** Difference of two ratios in percentage points: 0.33 vs 0.30 -> "+3,0 poin" */
export function pointChange(now: number | null, before: number | null): string | null {
  if (now === null || before === null) return null;
  const d = (now - before) * 100;
  return `${d > 0 ? "+" : d < 0 ? "−" : ""}${nf1.format(Math.abs(d))} poin`;
}

export function count(n: number | null | undefined): string {
  return n === null || n === undefined ? "–" : nf0.format(n);
}

function utc(iso: string) {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

/** "2026-11-21" -> "21 Nov" */
export function dayMonth(iso: string | null): string {
  if (!iso) return "–";
  return utc(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "2026-11-21" -> "21 Nov 2026" */
export function fullDate(iso: string | null): string {
  if (!iso) return "–";
  return utc(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "2026-11-21" -> "Sab" */
export function weekday(iso: string): string {
  return utc(iso).toLocaleDateString("id-ID", { weekday: "short", timeZone: "UTC" });
}

/** "2026-11" -> "November 2026" */
export function monthName(month: string): string {
  return utc(`${month}-01`).toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Parses an amount typed by a person: "174.624.844,50", "Rp 1.000.000", "174624844.5", "(5.000)". */
export function parseRupiah(raw: string): number | null {
  let s = raw.trim().replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/[()-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}
