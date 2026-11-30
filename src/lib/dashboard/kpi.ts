/**
 * KPI calculations for the dashboard, from the rows returned by the database function
 * dashboard_daily(). Pure functions so they can be unit tested without a database.
 *
 * Formulas (design doc, "Lima KPI utama"):
 * - Sales        = net sales P&L = food + beverage + service charge - discount
 * - COGS %       = total COGS / net sales                       (month to date, GL)
 * - Labor cost % = (salary + service charge incentives) / net sales (per month, as booked in ESB)
 * - Profit margin= net profit / net sales                        (owner/direksi only)
 * - Growth       = (this month - last month) / last month, over the same day range
 */

export interface DailyRow {
  day: string; // yyyy-mm-dd
  pos_sales_total: number | null;
  pos_discount: number | null;
  pos_net_sales: number | null;
  pos_service_charge: number | null;
  pos_bills: number | null;
  pos_pax: number | null;
  gl_posted: boolean;
  gl_net_sales: number;
  gl_cogs: number;
  gl_labor: number;
  gl_opex_other: number | null;
  gl_other: number | null;
  gl_net_profit: number | null;
}

/** Sales as shown on the dashboard for one day from the POS report: net sales + service charge. */
export function posSales(r: DailyRow): number | null {
  if (r.pos_net_sales === null) return null;
  return r.pos_net_sales + (r.pos_service_charge ?? 0);
}

export function hasPos(r: DailyRow): boolean {
  return r.pos_net_sales !== null;
}

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * The day range of the previous month that matches 1..cutoff of this month.
 * When the cutoff is the last day of the month, the whole previous month is used.
 * Otherwise the same day number, capped at the previous month's length (31 Mar -> 28/29 Feb).
 */
export function comparisonEnd(cutoff: string): string {
  const month = cutoff.slice(0, 7);
  const prev = previousMonth(month);
  const prevLast = lastDayOfMonth(prev);
  if (cutoff === lastDayOfMonth(month)) return prevLast;
  const day = Number(cutoff.slice(8, 10));
  const prevLen = Number(prevLast.slice(8, 10));
  return `${prev}-${String(Math.min(day, prevLen)).padStart(2, "0")}`;
}

export function growth(current: number, previous: number): number | null {
  if (!previous) return null;
  return (current - previous) / Math.abs(previous);
}

export function ratio(part: number, whole: number): number | null {
  return whole ? part / whole : null;
}

function sum(rows: DailyRow[], f: (r: DailyRow) => number | null | undefined): number {
  return rows.reduce((acc, r) => acc + (f(r) ?? 0), 0);
}

function upTo(rows: DailyRow[], last: string | null): DailyRow[] {
  return last ? rows.filter((r) => r.day <= last) : [];
}

export interface Period {
  from: string;
  to: string | null; // null = no data
}

export interface MonthKpi {
  month: string;
  /** Last day with POS data in the month, and last day whose sales journal is in the GL. */
  posThrough: string | null;
  glThrough: string | null;
  sales: { value: number; previous: number; growth: number | null; prevPeriod: Period };
  bills: { value: number; previous: number; growth: number | null };
  pax: number;
  avgPerBill: number | null;
  cogs: {
    value: number;
    netSales: number;
    pct: number | null;
    previousPct: number | null;
    prevPeriod: Period;
  };
  grossMarginPct: number | null;
  labor: {
    /** Labor booked in the month so far, as journaled in ESB (not spread per day). */
    value: number;
    pct: number | null; // over GL net sales up to glThrough
    booked: boolean;
    previousValue: number;
    previousPct: number | null; // previous full month
  };
  /** Null for managers. */
  profit: null | {
    value: number;
    marginPct: number | null;
    previousValue: number; // previous month, same day range
    previousMarginPct: number | null;
    previousFullValue: number;
    previousFullMarginPct: number | null;
  };
}

/**
 * @param current rows for every day of the selected month
 * @param previous rows for every day of the month before
 * @param opts.management owner/direksi: include net profit (the database returns null for managers)
 */
export function computeMonthKpi(
  month: string,
  current: DailyRow[],
  previous: DailyRow[],
  opts: { management: boolean },
): MonthKpi {
  const posDays = current.filter(hasPos);
  const posThrough = posDays.length ? posDays[posDays.length - 1].day : null;
  const glDays = current.filter((r) => r.gl_posted);
  const glThrough = glDays.length ? glDays[glDays.length - 1].day : null;

  const prevMonth = previousMonth(month);
  const prevFrom = `${prevMonth}-01`;

  // Sales and bills: POS, 1..posThrough vs the same days last month.
  const posPrevEnd = posThrough ? comparisonEnd(posThrough) : null;
  const curPos = upTo(current, posThrough);
  const prevPos = upTo(previous, posPrevEnd);
  const salesNow = sum(curPos, posSales);
  const salesPrev = sum(prevPos, posSales);
  const billsNow = sum(curPos, (r) => r.pos_bills);
  const billsPrev = sum(prevPos, (r) => r.pos_bills);

  // COGS: GL, 1..glThrough vs the same days last month.
  const glPrevEnd = glThrough ? comparisonEnd(glThrough) : null;
  const curGl = upTo(current, glThrough);
  const prevGl = upTo(previous, glPrevEnd);
  const glSales = sum(curGl, (r) => r.gl_net_sales);
  const cogs = sum(curGl, (r) => r.gl_cogs);
  const cogsPct = ratio(cogs, glSales);
  const prevCogsPct = ratio(sum(prevGl, (r) => r.gl_cogs), sum(prevGl, (r) => r.gl_net_sales));

  // Labor: everything booked in the month (salary is journaled once, usually at month end).
  const labor = sum(current, (r) => r.gl_labor);
  const prevLabor = sum(previous, (r) => r.gl_labor);
  const prevFullSales = sum(previous, (r) => r.gl_net_sales);

  let profit: MonthKpi["profit"] = null;
  if (opts.management) {
    const value = sum(curGl, (r) => r.gl_net_profit);
    const prevValue = sum(prevGl, (r) => r.gl_net_profit);
    const prevFull = sum(previous, (r) => r.gl_net_profit);
    profit = {
      value,
      marginPct: ratio(value, glSales),
      previousValue: prevValue,
      previousMarginPct: ratio(prevValue, sum(prevGl, (r) => r.gl_net_sales)),
      previousFullValue: prevFull,
      previousFullMarginPct: ratio(prevFull, prevFullSales),
    };
  }

  return {
    month,
    posThrough,
    glThrough,
    sales: {
      value: salesNow,
      previous: salesPrev,
      growth: growth(salesNow, salesPrev),
      prevPeriod: { from: prevFrom, to: posPrevEnd },
    },
    bills: { value: billsNow, previous: billsPrev, growth: growth(billsNow, billsPrev) },
    pax: sum(curPos, (r) => r.pos_pax),
    avgPerBill: ratio(salesNow, billsNow),
    cogs: { value: cogs, netSales: glSales, pct: cogsPct, previousPct: prevCogsPct, prevPeriod: { from: prevFrom, to: glPrevEnd } },
    grossMarginPct: cogsPct === null ? null : 1 - cogsPct,
    labor: {
      value: labor,
      pct: ratio(labor, glSales),
      booked: labor !== 0,
      previousValue: prevLabor,
      previousPct: ratio(prevLabor, prevFullSales),
    },
    profit,
  };
}

/**
 * Days whose average per bill is above 1.5x the month's average (e.g. one large table booking).
 * Flagged for a note, never treated as an error.
 */
export function unusualDays(rows: DailyRow[], factor = 1.5): Set<string> {
  const days = rows.filter((r) => hasPos(r) && (r.pos_bills ?? 0) > 0);
  const total = sum(days, posSales);
  const bills = sum(days, (r) => r.pos_bills);
  const flagged = new Set<string>();
  if (!bills) return flagged;
  const avg = total / bills;
  for (const r of days) {
    if ((posSales(r) ?? 0) / (r.pos_bills as number) > factor * avg) flagged.add(r.day);
  }
  return flagged;
}
