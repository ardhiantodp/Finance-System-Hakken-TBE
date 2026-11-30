import "server-only";
import type { CurrentUser } from "@/lib/auth";
import { createUserClient } from "@/lib/supabase/server";
import { computeMonthKpi, lastDayOfMonth, previousMonth, type DailyRow, type MonthKpi } from "./kpi";

export interface PnlRow {
  account_code: string;
  account_name: string;
  account_class: string;
  kpi_group: string | null;
  report_line: string;
  amount: number;
}

export interface DashboardData {
  outlets: { id: string; name: string }[];
  outletId: string;
  months: string[]; // yyyy-mm, newest first
  month: string;
  periodStatus: string;
  management: boolean;
  days: DailyRow[]; // selected month
  previousDays: DailyRow[]; // month before, for the chart comparison
  kpi: MonthKpi;
  notes: Record<string, string>;
  /** Owner/direksi only: P&L month to date, same days last month, and last month in full. */
  pnl: null | { current: PnlRow[]; previousSameDays: PnlRow[]; previousFull: PnlRow[] };
}

const NUMERIC_KEYS: (keyof DailyRow)[] = [
  "pos_sales_total", "pos_discount", "pos_net_sales", "pos_service_charge", "pos_bills", "pos_pax",
  "gl_net_sales", "gl_cogs", "gl_labor", "gl_opex_other", "gl_other", "gl_net_profit",
];

function toDailyRow(r: Record<string, unknown>): DailyRow {
  const out = { ...r } as Record<string, unknown>;
  for (const k of NUMERIC_KEYS) out[k] = r[k] === null || r[k] === undefined ? null : Number(r[k]);
  for (const k of ["gl_net_sales", "gl_cogs", "gl_labor"] as const) out[k] = (out[k] as number | null) ?? 0;
  return out as unknown as DailyRow;
}

export type LoadResult = { ok: true; data: DashboardData } | { ok: false; message: string };

export async function loadDashboard(
  user: CurrentUser,
  params: { outlet?: string; bulan?: string },
): Promise<LoadResult> {
  const supabase = await createUserClient();
  const management = user.role === "owner" || user.role === "direksi";

  const { data: outlets, error: outletErr } = await supabase.from("outlets").select("id, name").order("name");
  if (outletErr) return { ok: false, message: `Daftar outlet tidak bisa dibaca: ${outletErr.message}` };
  if (!outlets?.length) return { ok: false, message: "Akun ini belum ditugaskan ke outlet mana pun." };
  const outletId = outlets.some((o) => o.id === params.outlet) ? (params.outlet as string) : outlets[0].id;

  const { data: periods } = await supabase
    .from("period_status")
    .select("period_month, status")
    .eq("outlet_id", outletId)
    .order("period_month", { ascending: false });
  const months = (periods ?? []).map((p) => String(p.period_month).slice(0, 7));
  if (!months.length) return { ok: false, message: "Belum ada data. Unggah General Ledger dan Daily Sales Summary terlebih dahulu." };
  const month = params.bulan && months.includes(params.bulan) ? params.bulan : months[0];
  const periodStatus = periods?.find((p) => String(p.period_month).startsWith(month))?.status ?? "open";

  const prev = previousMonth(month);
  const { data: daily, error: dailyErr } = await supabase.rpc("dashboard_daily", {
    p_outlet: outletId,
    p_from: `${prev}-01`,
    p_to: lastDayOfMonth(month),
  });
  if (dailyErr) return { ok: false, message: `Data dashboard tidak bisa dihitung: ${dailyErr.message}` };
  const rows = (daily as Record<string, unknown>[]).map(toDailyRow);
  const days = rows.filter((r) => r.day.startsWith(month));
  const prevDays = rows.filter((r) => r.day.startsWith(prev));
  const kpi = computeMonthKpi(month, days, prevDays, { management });

  const { data: noteRows } = await supabase
    .from("day_notes")
    .select("note_date, note")
    .eq("outlet_id", outletId)
    .gte("note_date", `${month}-01`)
    .lte("note_date", lastDayOfMonth(month));
  const notes = Object.fromEntries((noteRows ?? []).map((n) => [n.note_date, n.note]));

  let pnl: DashboardData["pnl"] = null;
  if (management && kpi.glThrough) {
    const call = async (from: string, to: string | null) => {
      if (!to) return [];
      const { data, error } = await supabase.rpc("dashboard_pnl", { p_outlet: outletId, p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return (data as PnlRow[]).map((r) => ({ ...r, amount: Number(r.amount) }));
    };
    try {
      const [current, previousSameDays, previousFull] = await Promise.all([
        call(`${month}-01`, kpi.glThrough),
        call(`${prev}-01`, kpi.cogs.prevPeriod.to),
        call(`${prev}-01`, lastDayOfMonth(prev)),
      ]);
      pnl = { current, previousSameDays, previousFull };
    } catch (err) {
      return { ok: false, message: `Laba rugi tidak bisa dihitung: ${err instanceof Error ? err.message : err}` };
    }
  }

  return {
    ok: true,
    data: { outlets, outletId, months, month, periodStatus, management, days, previousDays: prevDays, kpi, notes, pnl },
  };
}
