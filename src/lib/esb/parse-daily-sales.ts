import { columnIndex, parsePeriodRange, parseEsbTimestamp, readHeader } from "./header";
import type { Cell, SheetRows } from "./workbook";

export interface DailySalesRow {
  salesDate: string;
  nonSalesTotal: number;
  salesTotal: number;
  discountTotal: number;
  voucherDiscount: number;
  netSales: number;
  serviceCharge: number;
  tax: number;
  vat: number;
  deliveryCost: number;
  orderFee: number;
  platformFee: number;
  rounding: number;
  grandTotal: number;
  pax: number;
  bills: number;
  sourceRow: number;
}

export interface ParsedDailySales {
  company: string;
  branch: string;
  salesType: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string | null;
  generatedBy: string | null;
  fileName: string | null;
  days: DailySalesRow[];
}

const MONEY_COLUMNS = {
  nonSalesTotal: "Non Sales Total",
  salesTotal: "Sales Total",
  discountTotal: "Discount Total",
  voucherDiscount: "Voucher Discount",
  netSales: "Net Sales",
  serviceCharge: "Service Charge Total",
  tax: "Tax Total",
  vat: "VAT Total",
  deliveryCost: "Delivery Cost",
  orderFee: "Order Fee",
  platformFee: "Platform Fee",
  rounding: "Rounding",
  grandTotal: "Grand Total",
} as const;

export function parseDailySales(sheet: SheetRows): ParsedDailySales {
  const header = readHeader(sheet, "daily_sales");
  const col = columnIndex(header.columns, [
    "Sales Date",
    "Pax Total",
    "Number of Bills",
    ...Object.values(MONEY_COLUMNS),
  ]);
  const period = parsePeriodRange(header.meta["Period"] ?? "");
  const salesType = header.meta["Sales Type"] ?? "";
  if (salesType !== "Sales") {
    throw new Error(`Daily Sales Summary harus diekspor dengan Sales Type "Sales" (file ini: "${salesType}").`);
  }

  const days: DailySalesRow[] = [];
  for (let i = header.headerRowIndex + 1; i < sheet.rows.length; i++) {
    const row = sheet.rows[i];
    const d = row[col["Sales Date"]];
    if (!(d instanceof Date)) continue; // total or blank rows
    const out = { salesDate: d.toISOString().slice(0, 10), sourceRow: i + 1 } as DailySalesRow;
    for (const [key, label] of Object.entries(MONEY_COLUMNS)) {
      (out as unknown as Record<string, number>)[key] = num(row[col[label]]);
    }
    out.pax = Math.round(num(row[col["Pax Total"]]));
    out.bills = Math.round(num(row[col["Number of Bills"]]));
    days.push(out);
  }

  return {
    company: header.company,
    branch: header.meta["Branch"] ?? "",
    salesType,
    periodStart: period.start,
    periodEnd: period.end,
    generatedAt: parseEsbTimestamp(header.meta["Generated"] ?? ""),
    generatedBy: header.meta["Generated Username"] || null,
    fileName: header.meta["Report File Name"] || null,
    days,
  };
}

function num(c: Cell | undefined): number {
  if (c === null || c === undefined || c === "") return 0;
  const n = typeof c === "number" ? c : Number(String(c));
  if (!Number.isFinite(n)) throw new Error(`Angka tidak valid: "${String(c)}"`);
  return Math.round(n * 10000) / 10000;
}
