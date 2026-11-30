/**
 * Import ESB exports into Supabase from the command line (same checks as the upload page).
 *
 *   npm run import:reports -- [--dry-run] <file.xlsx> [file2.xlsx ...]
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
 * Confirmations (shorter period, final month) are never given here: use the upload page for those.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { analyseReport, saveReport, type Analysis } from "../src/lib/import/import-report";
import { serviceRoleKey, supabaseUrl } from "../src/lib/supabase/env";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const files = args.filter((a) => a !== "--dry-run");
  if (!files.length) {
    console.error("Pemakaian: npm run import:reports -- [--dry-run] <file.xlsx> ...");
    process.exit(2);
  }
  const db = createClient(supabaseUrl(), serviceRoleKey(), { auth: { persistSession: false } });
  let failed = false;
  for (const f of files) {
    const buf = await readFile(f);
    const name = path.basename(f);
    if (dryRun) {
      print(name, await analyseReport(db, buf, name));
      continue;
    }
    const res = await saveReport(db, buf, name, { uploadedBy: null, isOwner: false, confirmations: [] });
    print(name, res.analysis);
    console.log(`  => ${res.ok ? "TERSIMPAN" : "TIDAK DISIMPAN"}: ${res.message}`);
    failed ||= !res.ok;
  }
  process.exit(failed ? 1 : 0);
}

function print(name: string, a: Analysis) {
  console.log(`\n${name}: ${a.kind ?? "?"} ${a.outlet?.name ?? ""} ${a.periodStart ?? ""}..${a.periodEnd ?? ""}`);
  a.summary.forEach((s) => console.log(`  ${s}`));
  for (const c of a.checks) {
    console.log(`  [${c.passed ? "LOLOS" : c.severity === "error" ? "GAGAL" : "PERINGATAN"}] ${c.id} ${c.title}`);
    c.details.slice(0, 5).forEach((d) => console.log(`      ${d}`));
  }
  a.errors.forEach((e) => console.log(`  ERROR: ${e}`));
  if (a.replaces) console.log(`  Menggantikan data s.d. ${a.replaces.periodEnd}`);
  if (a.needsConfirmation.length) console.log(`  Perlu konfirmasi: ${a.needsConfirmation.join(", ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
