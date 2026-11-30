import type { Cell, SheetRows } from "./workbook";

/**
 * Every ESB export starts the same way:
 *   row 1: report title, row 2: company name, then "Label | value" metadata rows,
 *   a blank row, and the column header row. Row positions differ per report,
 *   so the header row is found by its first column label, never by a fixed number.
 */
export interface EsbHeader {
  title: string;
  company: string;
  meta: Record<string, string>;
  /** 0-based index of the column header row. */
  headerRowIndex: number;
  columns: string[];
}

export type ReportKind = "gl" | "daily_sales";

const TITLES: Record<string, ReportKind> = {
  "General Ledger Report": "gl",
  "Daily Sales Summary Report": "daily_sales",
};

const FIRST_COLUMN: Record<ReportKind, string> = {
  gl: "Coa No",
  daily_sales: "Sales Date",
};

export function detectReportKind(rows: SheetRows): ReportKind | null {
  const title = String(rows.rows[0]?.[0] ?? "").trim();
  return TITLES[title] ?? null;
}

export function readHeader(sheet: SheetRows, kind: ReportKind): EsbHeader {
  const { rows } = sheet;
  const title = String(rows[0]?.[0] ?? "").trim();
  const company = String(rows[1]?.[0] ?? "").trim();
  const meta: Record<string, string> = {};
  const firstColumn = FIRST_COLUMN[kind];

  for (let i = 2; i < Math.min(rows.length, 40); i++) {
    const row = rows[i];
    const label = typeof row?.[0] === "string" ? row[0].trim() : "";
    if (label === firstColumn) {
      return {
        title,
        company,
        meta,
        headerRowIndex: i,
        columns: row.map((c) => String(c ?? "").trim()),
      };
    }
    if (label) meta[label] = cellText(row[1]);
  }
  throw new Error(`Baris header kolom "${firstColumn}" tidak ditemukan. Apakah ini report ESB yang benar?`);
}

function cellText(c: Cell): string {
  if (c instanceof Date) return c.toISOString();
  return c === null ? "" : String(c).trim();
}

/** ESB writes dates as "dd-mm-yyyy" text in headers; returns ISO "yyyy-mm-dd". */
export function parseEsbDate(text: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})/.exec(text.trim());
  if (!m) throw new Error(`Format tanggal tidak dikenali: "${text}"`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "01-10-2026 - 31-10-2026" -> { start: "2026-10-01", end: "2026-10-31" } */
export function parsePeriodRange(text: string): { start: string; end: string } {
  const parts = text.split(" - ").map((s) => s.trim());
  if (parts.length !== 2) throw new Error(`Format periode tidak dikenali: "${text}"`);
  return { start: parseEsbDate(parts[0]), end: parseEsbDate(parts[1]) };
}

/** "27-11-2026 13:14:04" (WIB) -> ISO timestamp with +07:00 offset. */
export function parseEsbTimestamp(text: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}+07:00`;
}

/** Map column labels to indexes and fail clearly when ESB renames or drops a column. */
export function columnIndex(columns: string[], required: readonly string[]): Record<string, number> {
  const index: Record<string, number> = {};
  const missing: string[] = [];
  for (const name of required) {
    const i = columns.indexOf(name);
    if (i < 0) missing.push(name);
    else index[name] = i;
  }
  if (missing.length) throw new Error(`Kolom tidak ditemukan di file: ${missing.join(", ")}`);
  return index;
}
