import type { ParsedDailySales } from "../esb/parse-daily-sales";
import type { ParsedGl } from "../esb/parse-gl";

export type Severity = "error" | "warning";

export interface CheckResult {
  id: string; // V1..V6, matches the design document
  title: string;
  passed: boolean;
  severity: Severity; // what a failure means: error = batch rejected, warning = flagged
  details: string[];
}

export interface ValidationContext {
  /** Company names exactly as they appear in ESB headers. */
  knownCompanies: string[];
  /** ESB branch names of active outlets, e.g. ["Hakken"]. */
  knownBranches: string[];
  /** Account codes already in coa_accounts. Empty = skip V4 (first import). */
  knownAccounts: Set<string>;
  /** GL accounts for menu sales (food + beverage). */
  salesAccounts: string[];
  /** GL account for PB1 payable. */
  taxAccount: string;
}

export const DEFAULT_CONTEXT: ValidationContext = {
  knownCompanies: ["CV Rokalindo Kagumi Jaya"],
  knownBranches: ["Hakken"],
  knownAccounts: new Set(),
  salesAccounts: ["4 1 01 01", "4 1 01 02"],
  taxAccount: "2 1 02 06",
};

const TOLERANCE = 1; // Rp1

export function hasBlockingFailure(results: CheckResult[]): boolean {
  return results.some((r) => !r.passed && r.severity === "error");
}

// ---------------------------------------------------------------------------
// General Ledger: V1-V4
// ---------------------------------------------------------------------------

export function validateGl(gl: ParsedGl, ctx: ValidationContext = DEFAULT_CONTEXT): CheckResult[] {
  return [checkHeader(gl.company, gl.branch, ctx, false), checkGlBalanced(gl), checkRunningBalance(gl), checkKnownAccounts(gl, ctx)];
}

function checkHeader(company: string, branch: string, ctx: ValidationContext, allowAllBranch: boolean): CheckResult {
  const details: string[] = [];
  if (!ctx.knownCompanies.includes(company)) details.push(`Perusahaan "${company}" belum terdaftar.`);
  const isAll = branch === "All" || branch === "All Location";
  if (isAll && !(allowAllBranch && ctx.knownBranches.length === 1)) {
    details.push('Branch "All" hanya boleh selama baru ada satu outlet. Ekspor per branch.');
  } else if (!isAll && !ctx.knownBranches.includes(branch)) {
    details.push(`Branch "${branch}" belum terdaftar sebagai outlet.`);
  }
  return { id: "V1", title: "Header file dikenali", passed: details.length === 0, severity: "error", details };
}

function checkGlBalanced(gl: ParsedGl): CheckResult {
  const details: string[] = [];
  let dr = 0;
  let cr = 0;
  const byRef = new Map<string, number>();
  for (const e of gl.entries) {
    dr += e.debit;
    cr += e.credit;
    const ref = e.referenceNumber ?? "(tanpa referensi)";
    byRef.set(ref, (byRef.get(ref) ?? 0) + e.debit - e.credit);
  }
  if (Math.abs(dr - cr) > TOLERANCE) details.push(`Total debit ${fmt(dr)} tidak sama dengan total kredit ${fmt(cr)}.`);
  for (const [ref, diff] of byRef) {
    if (Math.abs(diff) > TOLERANCE) details.push(`Referensi ${ref} tidak balance (selisih ${fmt(diff)}).`);
  }
  return { id: "V2", title: "GL balance (debit = kredit)", passed: details.length === 0, severity: "error", details };
}

function checkRunningBalance(gl: ParsedGl): CheckResult {
  const details: string[] = [];
  const opening = new Map(gl.openingBalances.map((o) => [o.accountCode, o.balance]));
  const computed = new Map<string, number>();
  const lastReported = new Map<string, number>();
  for (const e of gl.entries) {
    computed.set(e.accountCode, (computed.get(e.accountCode) ?? opening.get(e.accountCode) ?? 0) + e.debit - e.credit);
    if (e.runningBalance !== null) lastReported.set(e.accountCode, e.runningBalance);
  }
  for (const [code, value] of computed) {
    const reported = lastReported.get(code);
    if (reported !== undefined && Math.abs(reported - value) > TOLERANCE) {
      details.push(`Akun ${code}: saldo akhir di file ${fmt(reported)}, hasil hitung ${fmt(value)}.`);
    }
  }
  return { id: "V3", title: "Saldo berjalan GL konsisten", passed: details.length === 0, severity: "error", details };
}

function checkKnownAccounts(gl: ParsedGl, ctx: ValidationContext): CheckResult {
  if (ctx.knownAccounts.size === 0) {
    return { id: "V4", title: "Semua akun sudah terdaftar", passed: true, severity: "warning", details: ["Impor pertama: semua akun akan didaftarkan."] };
  }
  const codes = new Set([...gl.openingBalances.map((o) => o.accountCode), ...gl.entries.map((e) => e.accountCode)]);
  const unknown = [...codes].filter((c) => !ctx.knownAccounts.has(c)).sort();
  return {
    id: "V4",
    title: "Semua akun sudah terdaftar",
    passed: unknown.length === 0,
    severity: "warning",
    details: unknown.map((c) => `Akun baru ${c} perlu dipetakan.`),
  };
}

// ---------------------------------------------------------------------------
// Daily Sales Summary: V1, V5, V6 (V5/V6 need the GL of the same period)
// ---------------------------------------------------------------------------

export function validateDailySales(
  sales: ParsedDailySales,
  gl: ParsedGl | null,
  ctx: ValidationContext = DEFAULT_CONTEXT,
): CheckResult[] {
  const results = [checkHeader(sales.company, sales.branch, ctx, true)];
  if (!gl) {
    const skipped = ["GL periode yang sama belum diunggah, pengecekan dilewati."];
    results.push(
      { id: "V5", title: "Sales harian = sales di GL", passed: true, severity: "warning", details: skipped },
      { id: "V6", title: "Pajak harian = PB1 di GL", passed: true, severity: "warning", details: skipped },
    );
    return results;
  }

  const posSales = gl.entries.filter((e) => e.transactionType.startsWith("POS Sales"));
  const salesByDate = sumByDate(posSales.filter((e) => ctx.salesAccounts.includes(e.accountCode)), (e) => e.credit - e.debit);
  const taxByDate = sumByDate(posSales.filter((e) => e.accountCode === ctx.taxAccount), (e) => e.credit - e.debit);

  const v5: string[] = [];
  const v6: string[] = [];
  for (const day of sales.days) {
    if (day.salesDate < gl.periodStart || day.salesDate > gl.periodEnd) continue;
    const glSales = salesByDate.get(day.salesDate) ?? 0;
    const glTax = taxByDate.get(day.salesDate) ?? 0;
    if (Math.abs(glSales - day.salesTotal) > TOLERANCE) v5.push(`${day.salesDate}: POS ${fmt(day.salesTotal)}, GL ${fmt(glSales)}.`);
    if (Math.abs(glTax - day.tax) > TOLERANCE) v6.push(`${day.salesDate}: POS ${fmt(day.tax)}, GL ${fmt(glTax)}.`);
  }
  results.push(
    { id: "V5", title: "Sales harian = sales di GL", passed: v5.length === 0, severity: "warning", details: v5 },
    { id: "V6", title: "Pajak harian = PB1 di GL", passed: v6.length === 0, severity: "warning", details: v6 },
  );
  return results;
}

function sumByDate<T extends { journalDate: string }>(items: T[], value: (t: T) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) out.set(it.journalDate, (out.get(it.journalDate) ?? 0) + value(it));
  return out;
}

function fmt(n: number): string {
  return "Rp" + n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
}
