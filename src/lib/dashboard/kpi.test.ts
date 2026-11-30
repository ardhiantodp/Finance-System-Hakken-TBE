import { describe, expect, it } from "vitest";
import { comparisonEnd, computeMonthKpi, previousMonth, unusualDays, type DailyRow } from "./kpi";

/** Synthetic day: POS sales split as net + service charge, GL mirrors POS unless overridden. */
function day(date: string, o: Partial<DailyRow> & { sales?: number; bills?: number } = {}): DailyRow {
  const sales = o.sales ?? 1000;
  const pos = o.pos_net_sales === null ? null : sales;
  return {
    day: date,
    pos_sales_total: pos,
    pos_discount: pos === null ? null : 0,
    pos_net_sales: pos === null ? null : sales * 0.97,
    pos_service_charge: pos === null ? null : sales * 0.03,
    pos_bills: pos === null ? null : (o.bills ?? 10),
    pos_pax: pos === null ? null : (o.bills ?? 10),
    gl_posted: o.gl_posted ?? true,
    gl_net_sales: o.gl_net_sales ?? sales,
    gl_cogs: o.gl_cogs ?? sales * 0.3,
    gl_labor: o.gl_labor ?? 0,
    gl_opex_other: o.gl_opex_other ?? 0,
    gl_other: o.gl_other ?? 0,
    gl_net_profit: "gl_net_profit" in o ? (o.gl_net_profit as number | null) : sales * 0.7 - (o.gl_labor ?? 0),
  };
}

function month(m: string, days: number, f: (d: number) => Partial<DailyRow> & { sales?: number } = () => ({})) {
  return Array.from({ length: days }, (_, i) => day(`${m}-${String(i + 1).padStart(2, "0")}`, f(i + 1)));
}

describe("comparison window", () => {
  it("uses the same day number last month", () => {
    expect(comparisonEnd("2026-11-21")).toBe("2026-10-21");
  });
  it("uses the whole previous month when the month is complete", () => {
    expect(comparisonEnd("2026-11-30")).toBe("2026-10-31");
    expect(comparisonEnd("2027-03-31")).toBe("2027-02-28");
  });
  it("caps at the previous month's length", () => {
    expect(comparisonEnd("2027-03-30")).toBe("2027-02-28");
  });
  it("crosses the year", () => {
    expect(previousMonth("2027-01")).toBe("2026-12");
  });
});

describe("computeMonthKpi", () => {
  const oct = month("2026-10", 31, (d) => ({ gl_labor: d === 31 ? 300 : 0 }));

  it("compares month-to-date sales with the same days last month", () => {
    // Nov: POS up to the 21st, 1,100 a day; GL journaled up to the 20th.
    const nov = month("2026-11", 30, (d) => ({
      sales: 1100,
      pos_net_sales: d > 21 ? null : undefined,
      gl_posted: d <= 20,
      gl_net_sales: d <= 20 ? 1100 : 0,
      gl_cogs: d <= 20 ? 1100 * 0.33 : d === 21 ? 50 : 0, // COGS of a day not yet fully journaled is ignored
    }));
    const k = computeMonthKpi("2026-11", nov, oct, { management: true });
    expect(k.posThrough).toBe("2026-11-21");
    expect(k.glThrough).toBe("2026-11-20");
    expect(k.sales.value).toBeCloseTo(21 * 1100);
    expect(k.sales.previous).toBeCloseTo(21 * 1000);
    expect(k.sales.growth).toBeCloseTo(0.1);
    expect(k.sales.prevPeriod).toEqual({ from: "2026-10-01", to: "2026-10-21" });
    expect(k.cogs.pct).toBeCloseTo(0.33);
    expect(k.cogs.previousPct).toBeCloseTo(0.3);
    expect(k.cogs.prevPeriod.to).toBe("2026-10-20");
    expect(k.grossMarginPct).toBeCloseTo(0.67);
    expect(k.avgPerBill).toBeCloseTo(110);
  });

  it("shows labor as booked, without spreading it per day", () => {
    const nov = month("2026-11", 30);
    const k = computeMonthKpi("2026-11", nov, oct, { management: true });
    expect(k.labor.booked).toBe(false);
    expect(k.labor.value).toBe(0);
    expect(k.labor.previousValue).toBe(300);
    expect(k.labor.previousPct).toBeCloseTo(300 / 31000);

    const ko = computeMonthKpi("2026-10", oct, month("2026-09", 30), { management: true });
    expect(ko.labor.booked).toBe(true);
    expect(ko.labor.pct).toBeCloseTo(300 / 31000);
    expect(ko.profit?.value).toBeCloseTo(31 * 700 - 300);
  });

  it("leaves out net profit for managers", () => {
    const nov = month("2026-11", 30, () => ({ gl_net_profit: null }));
    const k = computeMonthKpi("2026-11", nov, oct, { management: false });
    expect(k.profit).toBeNull();
    expect(k.cogs.pct).toBeCloseTo(0.3);
  });

  it("handles a month without data", () => {
    const empty = month("2026-12", 31, () => ({ pos_net_sales: null, gl_posted: false, gl_net_sales: 0, gl_cogs: 0 }));
    const k = computeMonthKpi("2026-12", empty, month("2026-11", 30), { management: true });
    expect(k.posThrough).toBeNull();
    expect(k.sales.value).toBe(0);
    expect(k.sales.growth).toBeNull();
    expect(k.cogs.pct).toBeNull();
  });
});

describe("unusualDays", () => {
  it("flags a day whose average per bill is far above the month's average", () => {
    const rows = month("2026-10", 31, (d) => (d === 28 ? { sales: 8000, bills: 10 } : {}));
    expect([...unusualDays(rows)]).toEqual(["2026-10-28"]);
  });
});

describe("pnlLines", () => {
  it("builds net profit from the account groups", async () => {
    const { pnlLines } = await import("./pnl");
    const r = (account_code: string, account_class: string, kpi_group: string | null, amount: number) => ({
      account_code, account_name: account_code, account_class, kpi_group, report_line: "", amount,
    });
    const lines = pnlLines([
      r("4 1 01 01", "revenue", "sales_food", 1000),
      r("4 1 03 01", "contra_revenue", "discount", 10),
      r("5 1 01 01", "cogs", "cogs_food", 300),
      r("6 1 02 01", "opex", "labor", 200),
      r("6 1 01 02", "opex", "payment_fee", 15),
      r("6 1 03 03", "opex", "opex_other", 50),
      r("7 1 01 10", "other_income_expense", null, -5),
      r("3 1 03 01", "equity", "dividend", 400),
    ]);
    const get = (k: string) => lines.find((l) => l.key === k)!.amount;
    expect(get("net_sales")).toBe(990);
    expect(get("gross")).toBe(690);
    expect(get("net")).toBe(690 - 265 + 5);
    expect(get("dividend")).toBe(400);
  });
});
