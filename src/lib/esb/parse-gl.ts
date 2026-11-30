import { columnIndex, parsePeriodRange, parseEsbTimestamp, readHeader } from "./header";
import type { Cell, SheetRows } from "./workbook";

export interface GlOpeningBalance {
  accountCode: string;
  accountName: string;
  openingDate: string;
  debitCumulative: number;
  creditCumulative: number;
  balance: number;
  sourceRow: number;
}

export interface GlEntry {
  accountCode: string;
  accountName: string;
  journalDate: string;
  createdDate: string | null;
  createdBy: string | null;
  referenceNumber: string | null;
  transactionType: string;
  notes: string | null;
  glInfo: string | null;
  additionalInfo: string | null;
  debit: number;
  credit: number;
  runningBalance: number | null;
  vendorName: string | null;
  sourceRow: number;
}

export interface ParsedGl {
  company: string;
  branch: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string | null;
  generatedBy: string | null;
  fileName: string | null;
  openingBalances: GlOpeningBalance[];
  entries: GlEntry[];
}

const COLUMNS = [
  "Coa No",
  "Coa Description",
  "Branch",
  "Journal Date",
  "Created Date",
  "Created By",
  "Reference Number",
  "Transaction Type",
  "Notes",
  "General Ledger Info",
  "Additional Information",
  "Dr Amount (IDR)",
  "Cr Amount (IDR)",
  "Balance",
] as const;

const OPENING = "Opening Balance";

export function parseGl(sheet: SheetRows): ParsedGl {
  const header = readHeader(sheet, "gl");
  const col = columnIndex(header.columns, COLUMNS);
  const period = parsePeriodRange(header.meta["Period"] ?? "");
  const branch = header.meta["Branch"] ?? "";
  if (!branch || branch.toLowerCase() === "all") {
    throw new Error('General Ledger harus diekspor per branch, bukan "All".');
  }

  const openingBalances: GlOpeningBalance[] = [];
  const entries: GlEntry[] = [];

  for (let i = header.headerRowIndex + 1; i < sheet.rows.length; i++) {
    const row = sheet.rows[i];
    const code = text(row[col["Coa No"]]);
    if (!code) continue; // blank or footer rows
    const sourceRow = i + 1;
    const type = text(row[col["Transaction Type"]]) ?? "";
    const debit = money(row[col["Dr Amount (IDR)"]]);
    const credit = money(row[col["Cr Amount (IDR)"]]);
    const balance = moneyOrNull(row[col["Balance"]]);
    const accountName = text(row[col["Coa Description"]]) ?? "";
    const journalDate = date(row[col["Journal Date"]], sourceRow, "Journal Date");

    if (type === OPENING) {
      openingBalances.push({
        accountCode: code,
        accountName,
        openingDate: journalDate,
        debitCumulative: debit,
        creditCumulative: credit,
        balance: balance ?? debit - credit,
        sourceRow,
      });
      continue;
    }

    const glInfo = text(row[col["General Ledger Info"]]);
    entries.push({
      accountCode: code,
      accountName,
      journalDate,
      createdDate: dateOrNull(row[col["Created Date"]]),
      createdBy: text(row[col["Created By"]]),
      referenceNumber: text(row[col["Reference Number"]]),
      transactionType: type,
      notes: text(row[col["Notes"]]),
      glInfo,
      additionalInfo: text(row[col["Additional Information"]]),
      debit,
      credit,
      runningBalance: balance,
      vendorName: vendorFromInfo(glInfo),
      sourceRow,
    });
  }

  return {
    company: header.company,
    branch,
    periodStart: period.start,
    periodEnd: period.end,
    generatedAt: parseEsbTimestamp(header.meta["Generated"] ?? ""),
    generatedBy: header.meta["Generated Username"] || null,
    fileName: header.meta["Report File Name"] || null,
    openingBalances,
    entries,
  };
}

/** "Simple Purchase to PT Sukanda Djaya" / "Release Simple Purchase to X" -> vendor name. */
export function vendorFromInfo(info: string | null): string | null {
  if (!info) return null;
  const m = /(?:Simple Purchase|Purchase Payment|Disbursement) to (.+)$/.exec(info);
  return m ? m[1].trim() : null;
}

function text(c: Cell | undefined): string | null {
  if (c === null || c === undefined) return null;
  const s = (c instanceof Date ? c.toISOString() : String(c)).trim();
  return s === "" ? null : s;
}

function money(c: Cell | undefined): number {
  return moneyOrNull(c) ?? 0;
}

function moneyOrNull(c: Cell | undefined): number | null {
  if (c === null || c === undefined || c === "") return null;
  const n = typeof c === "number" ? c : Number(String(c).replace(/,/g, ""));
  if (!Number.isFinite(n)) throw new Error(`Nilai uang tidak valid: "${String(c)}"`);
  return Math.round(n * 10000) / 10000; // numeric(18,4)
}

function dateOrNull(c: Cell | undefined): string | null {
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  if (typeof c === "string" && /^\d{2}-\d{2}-\d{4}/.test(c)) {
    return `${c.slice(6, 10)}-${c.slice(3, 5)}-${c.slice(0, 2)}`;
  }
  return null;
}

function date(c: Cell | undefined, row: number, column: string): string {
  const d = dateOrNull(c);
  if (!d) throw new Error(`Baris ${row}: kolom ${column} bukan tanggal.`);
  return d;
}
