/**
 * Upload flow for ESB reports, shared by the upload page and the command-line script.
 *
 *   analyseReport(): read the file, validate it and compare it with what is already stored.
 *                    Nothing is written. The result is shown to the user as a preview.
 *   saveReport():    run analyseReport() again and, when allowed, store the data in one
 *                    database transaction (functions import_gl / import_daily_sales).
 *
 * The caller passes a Supabase client with the service role; who may upload is checked by
 * the caller before calling these functions.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { detectReportKind, type ReportKind } from "../esb/header";
import { parseDailySales, type DailySalesRow, type ParsedDailySales } from "../esb/parse-daily-sales";
import { parseGl, type GlEntry, type ParsedGl } from "../esb/parse-gl";
import { readFirstSheet } from "../esb/workbook";
import {
  DEFAULT_CONTEXT,
  hasBlockingFailure,
  validateDailySales,
  validateGl,
  type CheckResult,
  type ValidationContext,
} from "../validation/validate";

export const REPORT_LABEL: Record<ReportKind, string> = {
  gl: "General Ledger",
  daily_sales: "Daily Sales Summary",
};

export const STORAGE_BUCKET = "esb-reports";

/** Something the user must explicitly agree to before saving. */
export type Confirmation = "shorter_period" | "final_period";

export interface Analysis {
  ok: boolean;
  /** Blocking problems in plain language. When present, the file cannot be saved. */
  errors: string[];
  kind: ReportKind | null;
  fileName: string;
  fileHash: string;
  outlet: { id: string; name: string } | null;
  periodStart: string | null;
  periodEnd: string | null;
  generatedAt: string | null;
  /** Short facts about the file, e.g. "2.091 baris jurnal". */
  summary: string[];
  checks: CheckResult[];
  /** What happens to data already stored for the same month. */
  replaces: { batchId: string; periodEnd: string; uploadedAt: string } | null;
  needsConfirmation: Confirmation[];
  /** Only an owner may replace a month that is already final. */
  ownerOnly: boolean;
}

export interface SaveOptions {
  uploadedBy: string | null;
  isOwner: boolean;
  confirmations: Confirmation[];
}

export interface SaveResult {
  ok: boolean;
  message: string;
  analysis: Analysis;
  batchId?: string;
}

type Parsed = { kind: "gl"; data: ParsedGl } | { kind: "daily_sales"; data: ParsedDailySales };

interface Outlet {
  id: string;
  name: string;
  esb_branch_name: string;
  company_id: string;
  companies: { esb_company_name: string | null } | null;
}

export async function analyseReport(db: SupabaseClient, file: Buffer, fileName: string): Promise<Analysis> {
  const fileHash = createHash("sha256").update(file).digest("hex");
  const result: Analysis = {
    ok: false,
    errors: [],
    kind: null,
    fileName,
    fileHash,
    outlet: null,
    periodStart: null,
    periodEnd: null,
    generatedAt: null,
    summary: [],
    checks: [],
    replaces: null,
    needsConfirmation: [],
    ownerOnly: false,
  };

  let parsed: Parsed;
  try {
    const sheet = await readFirstSheet(file);
    const kind = detectReportKind(sheet);
    if (!kind) {
      result.errors.push("Jenis report tidak dikenali. Saat ini yang bisa diunggah: General Ledger dan Daily Sales Summary.");
      return result;
    }
    parsed = kind === "gl" ? { kind, data: parseGl(sheet) } : { kind, data: parseDailySales(sheet) };
  } catch (err) {
    result.errors.push(`File tidak bisa dibaca: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }

  const { kind, data } = parsed;
  result.kind = kind;
  result.periodStart = data.periodStart;
  result.periodEnd = data.periodEnd;
  result.generatedAt = data.generatedAt;

  if (!data.periodStart.endsWith("-01") || data.periodStart.slice(0, 7) !== data.periodEnd.slice(0, 7)) {
    result.errors.push(
      "Periode harus mulai tanggal 1 dan dalam satu bulan (misalnya 01-11-2026 s.d. 14-11-2026). Ekspor ulang dari ESB dengan periode tersebut.",
    );
  }

  // Outlet and validation context from the database.
  const outlets = await select<Outlet[]>(
    db.from("outlets").select("id, name, esb_branch_name, company_id, companies(esb_company_name)").eq("is_active", true),
  );
  const ctx: ValidationContext = {
    ...DEFAULT_CONTEXT,
    knownCompanies: [...new Set(outlets.map((o) => o.companies?.esb_company_name).filter((n): n is string => !!n))],
    knownBranches: [...new Set(outlets.map((o) => o.esb_branch_name))],
  };
  const outlet = findOutlet(outlets, data.company, data.branch);
  if (!outlet) {
    result.errors.push(`Outlet untuk perusahaan "${data.company}" dan branch "${data.branch}" tidak ditemukan.`);
  } else {
    result.outlet = { id: outlet.id, name: outlet.name };
    const accounts = await select<{ code: string }[]>(
      db.from("coa_accounts").select("code").eq("company_id", outlet.company_id),
    );
    ctx.knownAccounts = new Set(accounts.map((a) => a.code));
  }

  if (kind === "gl") {
    result.summary.push(
      `${fmtInt(data.entries.length)} baris jurnal, saldo awal ${fmtInt(data.openingBalances.length)} akun`,
      `Total debit ${fmtRp(data.entries.reduce((s, e) => s + e.debit, 0))}`,
    );
    result.checks = validateGl(data, ctx);
    if (outlet) {
      const sales = await storedDailySales(db, outlet.id, data.periodStart, data.periodEnd);
      if (sales) {
        const cross = validateDailySales(sales, data, ctx).filter((r) => r.id === "V5" || r.id === "V6");
        result.checks.push(...labelCrossChecks(cross, "Daily Sales yang sudah tersimpan"));
      }
    }
  } else {
    result.summary.push(
      `${fmtInt(data.days.length)} hari`,
      `Net sales ${fmtRp(data.days.reduce((s, d) => s + d.netSales, 0))}`,
      `${fmtInt(data.days.reduce((s, d) => s + d.bills, 0))} bill, ${fmtInt(data.days.reduce((s, d) => s + d.pax, 0))} pax`,
    );
    const gl = outlet ? await storedGl(db, outlet.id, data.periodStart, data.periodEnd, ctx) : null;
    result.checks = validateDailySales(data, gl, ctx);
    if (gl) result.checks = labelCrossChecks(result.checks, "GL yang sudah tersimpan");
  }

  if (outlet) {
    const dupes = await select<{ id: string }[]>(
      db.from("import_batches").select("id").eq("file_hash", fileHash).neq("status", "rejected").limit(1),
    );
    if (dupes.length) result.errors.push("File yang sama persis sudah pernah diunggah.");

    const current = await select<{ id: string; period_end: string; uploaded_at: string }[]>(
      db
        .from("import_batches")
        .select("id, period_end, uploaded_at")
        .eq("report_type", kind)
        .eq("outlet_id", outlet.id)
        .eq("period_start", data.periodStart)
        .eq("status", "active")
        .limit(1),
    );
    if (current[0]) {
      result.replaces = { batchId: current[0].id, periodEnd: current[0].period_end, uploadedAt: current[0].uploaded_at };
      if (data.periodEnd < current[0].period_end) result.needsConfirmation.push("shorter_period");
    }

    const status = await select<{ status: string }[]>(
      db.from("period_status").select("status").eq("outlet_id", outlet.id).eq("period_month", data.periodStart.slice(0, 8) + "01"),
    );
    if (status[0]?.status === "final") {
      result.needsConfirmation.push("final_period");
      result.ownerOnly = true;
    }
  }

  if (hasBlockingFailure(result.checks)) {
    result.errors.push("Ada pengecekan yang gagal. Periksa file di ESB lalu ekspor ulang.");
  }
  result.ok = result.errors.length === 0;
  return result;
}

export async function saveReport(
  db: SupabaseClient,
  file: Buffer,
  fileName: string,
  options: SaveOptions,
): Promise<SaveResult> {
  const analysis = await analyseReport(db, file, fileName);
  if (!analysis.ok || !analysis.kind || !analysis.outlet || !analysis.periodStart || !analysis.periodEnd) {
    return { ok: false, message: analysis.errors.join(" ") || "File tidak bisa disimpan.", analysis };
  }
  if (analysis.ownerOnly && !options.isOwner) {
    return { ok: false, message: "Bulan ini sudah final. Hanya owner yang bisa mengganti datanya.", analysis };
  }
  const missing = analysis.needsConfirmation.filter((c) => !options.confirmations.includes(c));
  if (missing.length) {
    return { ok: false, message: "Mohon centang konfirmasi terlebih dahulu.", analysis };
  }

  // Parse once more for the rows; analyseReport() already proved the file is valid.
  const sheet = await readFirstSheet(file);
  const storagePath = `${analysis.outlet.id}/${analysis.kind}/${analysis.periodStart}/${analysis.fileHash}.xlsx`;
  const batch = {
    report_type: analysis.kind,
    outlet_id: analysis.outlet.id,
    period_start: analysis.periodStart,
    period_end: analysis.periodEnd,
    esb_generated_at: analysis.generatedAt,
    esb_file_name: fileName,
    file_hash: analysis.fileHash,
    storage_path: storagePath,
    uploaded_by: options.uploadedBy,
    validation_summary: analysis.checks,
  } as Record<string, unknown>;
  const confirmFinal = options.confirmations.includes("final_period") && options.isOwner;

  let rpc;
  if (analysis.kind === "gl") {
    const gl = parseGl(sheet);
    batch.esb_generated_by = gl.generatedBy;
    rpc = await db.rpc("import_gl", {
      p_batch: batch,
      p_accounts: uniqueAccounts(gl),
      p_opening: gl.openingBalances.map((o) => ({
        account_code: o.accountCode,
        opening_date: o.openingDate,
        debit_cumulative: o.debitCumulative,
        credit_cumulative: o.creditCumulative,
        balance: o.balance,
      })),
      p_entries: gl.entries.map(entryRow),
      p_confirm_final: confirmFinal,
    });
  } else {
    const sales = parseDailySales(sheet);
    batch.esb_generated_by = sales.generatedBy;
    rpc = await db.rpc("import_daily_sales", {
      p_batch: batch,
      p_days: sales.days.map(dayRow),
      p_confirm_final: confirmFinal,
    });
  }
  if (rpc.error) return { ok: false, message: `Gagal menyimpan: ${rpc.error.message}`, analysis };

  const saved = rpc.data as { batch_id: string; entries?: number; days?: number; new_accounts?: number };

  // The original file is kept for audit. Failing here does not undo the import.
  const upload = await db.storage.from(STORAGE_BUCKET).upload(storagePath, file, {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    upsert: true,
  });

  const parts = [`${REPORT_LABEL[analysis.kind]} ${analysis.outlet.name} tersimpan`];
  if (saved.entries !== undefined) parts.push(`${fmtInt(saved.entries)} baris jurnal`);
  if (saved.days !== undefined) parts.push(`${fmtInt(saved.days)} hari`);
  if (saved.new_accounts) parts.push(`${fmtInt(saved.new_accounts)} akun baru terdaftar`);
  let message = parts.join(", ") + ".";
  if (analysis.replaces) message += " Data sebelumnya untuk bulan ini sudah diganti.";
  if (upload.error) message += ` (File asli gagal disimpan ke arsip: ${upload.error.message})`;
  return { ok: true, message, analysis, batchId: saved.batch_id };
}

// ---------------------------------------------------------------------------

function findOutlet(outlets: Outlet[], company: string, branch: string): Outlet | null {
  const ofCompany = outlets.filter((o) => o.companies?.esb_company_name === company);
  if (branch === "All" || branch === "All Location") return ofCompany.length === 1 ? ofCompany[0] : null;
  return ofCompany.find((o) => o.esb_branch_name === branch) ?? null;
}

/** Cross-checks against stored data are labelled so the user knows what was compared. */
function labelCrossChecks(results: CheckResult[], against: string): CheckResult[] {
  return results.map((r) =>
    r.id === "V5" || r.id === "V6" ? { ...r, title: `${r.title} (dibandingkan dengan ${against})` } : r,
  );
}

async function storedGl(
  db: SupabaseClient,
  outletId: string,
  start: string,
  end: string,
  ctx: ValidationContext,
): Promise<ParsedGl | null> {
  const batches = await select<{ period_end: string }[]>(
    db
      .from("import_batches")
      .select("period_end")
      .eq("report_type", "gl")
      .eq("outlet_id", outletId)
      .eq("period_start", start)
      .eq("status", "active"),
  );
  if (!batches[0]) return null;
  const rows = await select<{ account_code: string; journal_date: string; transaction_type: string; debit: number; credit: number }[]>(
    db
      .from("gl_entries_active")
      .select("account_code, journal_date, transaction_type, debit, credit")
      .eq("outlet_id", outletId)
      .gte("journal_date", start)
      .lte("journal_date", end)
      .like("transaction_type", "POS Sales%")
      .in("account_code", [...ctx.salesAccounts, ctx.taxAccount])
      .limit(10000),
  );
  return {
    company: "",
    branch: "",
    periodStart: start,
    // Only compare days that both reports cover.
    periodEnd: batches[0].period_end < end ? batches[0].period_end : end,
    generatedAt: null,
    generatedBy: null,
    fileName: null,
    openingBalances: [],
    entries: rows.map(
      (r) =>
        ({
          accountCode: r.account_code,
          journalDate: r.journal_date,
          transactionType: r.transaction_type,
          debit: Number(r.debit),
          credit: Number(r.credit),
        }) as GlEntry,
    ),
  };
}

async function storedDailySales(db: SupabaseClient, outletId: string, start: string, end: string): Promise<ParsedDailySales | null> {
  const rows = await select<{ sales_date: string; sales_total: number; tax: number }[]>(
    db
      .from("pos_daily_sales_active")
      .select("sales_date, sales_total, tax")
      .eq("outlet_id", outletId)
      .gte("sales_date", start)
      .lte("sales_date", end),
  );
  if (!rows.length) return null;
  return {
    company: "",
    branch: "",
    salesType: "Sales",
    periodStart: start,
    periodEnd: end,
    generatedAt: null,
    generatedBy: null,
    fileName: null,
    days: rows.map((r) => ({ salesDate: r.sales_date, salesTotal: Number(r.sales_total), tax: Number(r.tax) }) as DailySalesRow),
  };
}

function uniqueAccounts(gl: ParsedGl) {
  const map = new Map<string, string>();
  for (const o of gl.openingBalances) map.set(o.accountCode, o.accountName);
  for (const e of gl.entries) map.set(e.accountCode, e.accountName);
  return [...map].map(([code, name]) => ({ code, name }));
}

function entryRow(e: GlEntry) {
  return {
    account_code: e.accountCode,
    journal_date: e.journalDate,
    created_date: e.createdDate,
    created_by: e.createdBy,
    reference_number: e.referenceNumber,
    transaction_type: e.transactionType,
    notes: e.notes,
    gl_info: e.glInfo,
    additional_info: e.additionalInfo,
    debit: e.debit,
    credit: e.credit,
    running_balance: e.runningBalance,
    vendor_name: e.vendorName,
    source_row: e.sourceRow,
  };
}

function dayRow(d: DailySalesRow) {
  return {
    sales_date: d.salesDate,
    non_sales_total: d.nonSalesTotal,
    sales_total: d.salesTotal,
    discount_total: d.discountTotal,
    voucher_discount: d.voucherDiscount,
    net_sales: d.netSales,
    service_charge: d.serviceCharge,
    tax: d.tax,
    vat: d.vat,
    delivery_cost: d.deliveryCost,
    order_fee: d.orderFee,
    platform_fee: d.platformFee,
    rounding: d.rounding,
    grand_total: d.grandTotal,
    pax: d.pax,
    bills: d.bills,
  };
}

async function select<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(`Database: ${error.message}`);
  return (data ?? []) as T;
}

function fmtInt(n: number): string {
  return n.toLocaleString("id-ID");
}

function fmtRp(n: number): string {
  return "Rp" + n.toLocaleString("id-ID", { maximumFractionDigits: 0 });
}
