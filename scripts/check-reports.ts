/**
 * Parse and validate ESB exports locally, without a database.
 *
 *   npm run check:reports -- <General Ledger.xlsx> [Daily Sales Summary.xlsx]
 *
 * Prints what would be imported and the result of checks V1-V6.
 */
import { readFile } from "node:fs/promises";
import { detectReportKind } from "../src/lib/esb/header";
import { parseDailySales, type ParsedDailySales } from "../src/lib/esb/parse-daily-sales";
import { parseGl, type ParsedGl } from "../src/lib/esb/parse-gl";
import { readFirstSheet } from "../src/lib/esb/workbook";
import { hasBlockingFailure, validateDailySales, validateGl, type CheckResult } from "../src/lib/validation/validate";

async function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("Pemakaian: npm run check:reports -- <file.xlsx> [file2.xlsx]");
    process.exit(2);
  }

  let gl: ParsedGl | null = null;
  let sales: ParsedDailySales | null = null;
  for (const f of files) {
    const sheet = await readFirstSheet(await readFile(f));
    const kind = detectReportKind(sheet);
    if (kind === "gl") gl = parseGl(sheet);
    else if (kind === "daily_sales") sales = parseDailySales(sheet);
    else console.warn(`Dilewati (jenis report belum didukung): ${f}`);
  }

  let failed = false;
  if (gl) {
    console.log(`\nGeneral Ledger ${gl.branch} ${gl.periodStart}..${gl.periodEnd}`);
    console.log(`  saldo awal: ${gl.openingBalances.length} akun, mutasi: ${gl.entries.length} baris`);
    failed = report(validateGl(gl)) || failed;
  }
  if (sales) {
    const net = sales.days.reduce((s, d) => s + d.netSales, 0);
    console.log(`\nDaily Sales Summary ${sales.branch} ${sales.periodStart}..${sales.periodEnd}`);
    console.log(`  ${sales.days.length} hari, net sales ${net.toLocaleString("id-ID")}`);
    failed = report(validateDailySales(sales, gl)) || failed;
  }
  process.exit(failed ? 1 : 0);
}

function report(results: CheckResult[]): boolean {
  for (const r of results) {
    const mark = r.passed ? "LOLOS " : r.severity === "error" ? "GAGAL " : "PERINGATAN";
    console.log(`  [${mark}] ${r.id} ${r.title}`);
    for (const d of r.details.slice(0, 10)) console.log(`           ${d}`);
  }
  return hasBlockingFailure(results);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
