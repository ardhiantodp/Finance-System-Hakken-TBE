import ExcelJS from "exceljs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectReportKind } from "./header";
import { parseDailySales } from "./parse-daily-sales";
import { parseGl, vendorFromInfo } from "./parse-gl";
import { readFirstSheet } from "./workbook";
import { hasBlockingFailure, validateDailySales, validateGl } from "../validation/validate";

type Row = (string | number | Date | null)[];

/** Build an in-memory workbook shaped like an ESB export (synthetic numbers, no real data). */
async function workbook(rows: Row[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Report");
  rows.forEach((r, i) => (r.length ? ws.getRow(i + 1).values = r : undefined));
  return readFirstSheet(Buffer.from(await wb.xlsx.writeBuffer()));
}

const GL_HEADER = [
  "Coa No", "Coa Description", "Branch", "Journal Date", "Created Date", "Created By", "Reference Number",
  "Transaction Type", "Notes", "Cost Center", "Project", "General Ledger Info", "Additional Information",
  "Dr Amount (IDR)", "Cr Amount (IDR)", "Balance",
];
const d = (s: string) => new Date(`${s}T00:00:00Z`);

function glRows(extra: Row[] = []): Row[] {
  return [
    ["General Ledger Report"], ["CV Rokalindo Kagumi Jaya"], [],
    ["Generated", "01-12-2026 09:00:00"], ["Period", "01-11-2026 - 30-11-2026"], ["Branch", "Hakken"],
    ["Generated Username", "TESTER"], ["Report File Name", "General Ledger Report - test"], [],
    GL_HEADER,
    ["1 1 02 01", "Bank", "Hakken", d("2026-10-31"), d("2026-10-31"), null, "Opening Balance", "Opening Balance", null, null, null, "Opening Balance", null, 1000, 400, 600],
    ["1 1 02 01", "Bank", "Hakken", d("2026-11-02"), d("2026-11-03"), "Superadmin", "RP1", "Release Payment", null, null, null, "Release Simple Purchase to Toko Contoh", null, 0, 100, 500],
    ["2 1 01 01", "AP", "Hakken", d("2026-11-02"), d("2026-11-03"), "Superadmin", "RP1", "Release Payment", null, null, null, null, null, 100, 0, 100],
    ["1 1 03 10", "Piutang", "Hakken", d("2026-11-01"), d("2026-11-01"), "15223", "POS Sales - Hakken", "POS Sales - Hakken", null, null, null, null, null, 1210, 0, 1210],
    ["4 1 01 02", "Sales - Beverage", "Hakken", d("2026-11-01"), d("2026-11-01"), "15223", "POS Sales - Hakken", "POS Sales - Hakken", null, null, null, null, null, 0, 1100, -1100],
    ["2 1 02 06", "Pb1 payable", "Hakken", d("2026-11-01"), d("2026-11-01"), "15223", "POS Sales - Hakken", "POS Sales - Hakken", null, null, null, null, null, 0, 110, -110],
    ...extra,
  ];
}

describe("General Ledger parser", () => {
  it("separates opening balances from movements and keeps row numbers", async () => {
    const sheet = await workbook(glRows());
    expect(detectReportKind(sheet)).toBe("gl");
    const gl = parseGl(sheet);
    expect(gl.periodStart).toBe("2026-11-01");
    expect(gl.periodEnd).toBe("2026-11-30");
    expect(gl.generatedAt).toBe("2026-12-01T09:00:00+07:00");
    expect(gl.openingBalances).toHaveLength(1);
    expect(gl.openingBalances[0]).toMatchObject({ accountCode: "1 1 02 01", debitCumulative: 1000, creditCumulative: 400, balance: 600, openingDate: "2026-10-31" });
    expect(gl.entries).toHaveLength(5);
    expect(gl.entries[0]).toMatchObject({ journalDate: "2026-11-02", createdDate: "2026-11-03", vendorName: "Toko Contoh", sourceRow: 12 });
  });

  it("passes V1-V4 on a balanced ledger", async () => {
    const results = validateGl(parseGl(await workbook(glRows())));
    expect(results.every((r) => r.passed)).toBe(true);
  });

  it("rejects an unbalanced journal (V2)", async () => {
    const gl = parseGl(await workbook(glRows([
      ["6 1 07 08", "Misc", "Hakken", d("2026-11-05"), d("2026-11-05"), "Superadmin", "RP9", "Release Payment", null, null, null, null, null, 50, 0, 50],
    ])));
    const results = validateGl(gl);
    expect(results.find((r) => r.id === "V2")?.passed).toBe(false);
    expect(hasBlockingFailure(results)).toBe(true);
  });

  it("rejects a ledger exported for all branches", async () => {
    const rows = glRows();
    rows[5] = ["Branch", "All"];
    await expect(workbook(rows).then(parseGl)).rejects.toThrow(/per branch/);
  });

  it("reads vendor names from General Ledger Info", () => {
    expect(vendorFromInfo("Simple Purchase to PT Sukanda Djaya")).toBe("PT Sukanda Djaya");
    expect(vendorFromInfo("Release Purchase Payment to BurgerAH")).toBe("BurgerAH");
    expect(vendorFromInfo("Opening Balance")).toBeNull();
  });
});

describe("Daily Sales Summary parser", () => {
  const header = [
    "Sales Date", "Sales Type", "Branch", "Non Sales Total", "Sales Total", "Discount Total", "Voucher Discount",
    "Net Sales", "Service Charge Total", "Tax Total", "VAT Total", "Delivery Cost", "Order Fee", "Platform Fee",
    "Grand Total Before Rounding", "Rounding", "Grand Total", "DPP", "Pax Total", "Average Net Sales Per Pax",
    "Number of Bills", "Average Net Sales Per Bill",
  ];
  const rows: Row[] = [
    ["Daily Sales Summary Report"], ["CV Rokalindo Kagumi Jaya"], [],
    ["Generated", "01-12-2026 09:00:00"], ["Period", "01-11-2026 - 30-11-2026"], ["Branch", "All"],
    ["Sales Type", "Sales"], ["Mode", "Date"], [],
    header,
    [d("2026-11-01"), "Sales", "All Location", 0, 1100, 0, 0, 1100, 0, 110, 0, 0, 0, 0, 1210, 0, 1210, 0, 2, 550, 2, 550],
  ];

  it("parses one row per date and cross-checks against the GL (V5, V6)", async () => {
    const sales = parseDailySales(await workbook(rows));
    expect(sales.days).toEqual([expect.objectContaining({ salesDate: "2026-11-01", salesTotal: 1100, tax: 110, pax: 2, bills: 2 })]);
    const gl = parseGl(await workbook(glRows()));
    const results = validateDailySales(sales, gl);
    expect(results.map((r) => [r.id, r.passed])).toEqual([["V1", true], ["V5", true], ["V6", true]]);
  });

  it("flags a day where POS and GL disagree (V5)", async () => {
    const changed = rows.map((r) => [...r]);
    changed[10][4] = 1500;
    const results = validateDailySales(parseDailySales(await workbook(changed)), parseGl(await workbook(glRows())));
    expect(results.find((r) => r.id === "V5")?.passed).toBe(false);
    expect(hasBlockingFailure(results)).toBe(false); // warning only
  });
});

/**
 * Optional check against real ESB exports. Real files are never committed;
 * point ESB_FIXTURES_DIR at a local folder that holds them.
 */
const fixtures = process.env.ESB_FIXTURES_DIR;
describe.runIf(Boolean(fixtures))("real ESB exports (ESB_FIXTURES_DIR)", () => {
  it("parses and validates every GL and Daily Sales file found", async () => {
    const files = (await readdir(fixtures!)).filter((f) => f.endsWith(".xlsx"));
    for (const f of files) {
      const sheet = await readFirstSheet(await readFile(path.join(fixtures!, f)));
      const kind = detectReportKind(sheet);
      if (kind === "gl") expect(hasBlockingFailure(validateGl(parseGl(sheet)))).toBe(false);
      if (kind === "daily_sales") expect(parseDailySales(sheet).days.length).toBeGreaterThan(0);
    }
  });
});
