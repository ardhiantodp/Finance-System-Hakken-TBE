import type { PnlRow } from "./load";

export interface PnlLine {
  key: string;
  label: string;
  /** Sign as shown: income positive, costs shown positive and subtracted. */
  amount: number;
  kind: "item" | "subtotal" | "total" | "memo";
  accounts: { code: string; name: string; amount: number }[];
}

interface Group {
  key: string;
  label: string;
  match: (r: PnlRow) => boolean;
}

const GROUPS: Group[] = [
  { key: "sales", label: "Penjualan (food, beverage, service charge)", match: (r) => r.account_class === "revenue" },
  { key: "discount", label: "Diskon", match: (r) => r.account_class === "contra_revenue" },
  { key: "cogs", label: "HPP", match: (r) => r.account_class === "cogs" },
  { key: "labor", label: "Biaya tenaga kerja", match: (r) => r.account_class === "opex" && r.kpi_group === "labor" },
  { key: "payment_fee", label: "Biaya pembayaran (MDR, QRIS)", match: (r) => r.account_class === "opex" && r.kpi_group === "payment_fee" },
  {
    key: "opex_other",
    label: "Biaya operasional lain",
    match: (r) => (r.account_class === "opex" || r.account_class === "depreciation") && r.kpi_group !== "labor" && r.kpi_group !== "payment_fee",
  },
  { key: "other", label: "Beban / (pendapatan) lain", match: (r) => r.account_class === "other_income_expense" || r.account_class === "tax" },
  { key: "dividend", label: "Dividen dibayarkan", match: (r) => r.kpi_group === "dividend" },
];

function group(rows: PnlRow[], g: Group) {
  const accounts = rows.filter(g.match).map((r) => ({ code: r.account_code, name: r.account_name, amount: r.amount }));
  return { amount: accounts.reduce((a, r) => a + r.amount, 0), accounts };
}

/** Turns per-account amounts from dashboard_pnl() into the P&L lines shown on the dashboard. */
export function pnlLines(rows: PnlRow[]): PnlLine[] {
  const g = Object.fromEntries(GROUPS.map((x) => [x.key, group(rows, x)]));
  const label = (k: string) => GROUPS.find((x) => x.key === k)!.label;
  const item = (k: string): PnlLine => ({ key: k, label: label(k), amount: g[k].amount, kind: "item", accounts: g[k].accounts });

  const netSales = g.sales.amount - g.discount.amount;
  const gross = netSales - g.cogs.amount;
  const opex = g.labor.amount + g.payment_fee.amount + g.opex_other.amount;
  const net = gross - opex - g.other.amount;

  return [
    item("sales"),
    item("discount"),
    { key: "net_sales", label: "Penjualan bersih", amount: netSales, kind: "subtotal", accounts: [] },
    item("cogs"),
    { key: "gross", label: "Laba kotor", amount: gross, kind: "subtotal", accounts: [] },
    item("labor"),
    item("payment_fee"),
    item("opex_other"),
    item("other"),
    { key: "net", label: "Laba bersih", amount: net, kind: "total", accounts: [] },
    { ...item("dividend"), kind: "memo" },
  ];
}
