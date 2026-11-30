import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { fullDate, rupiah } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import { AppShell } from "../app-nav";
import { Icon } from "../icons";
import { deleteBankBalance } from "./actions";
import { BankForm } from "./bank-form";

export const dynamic = "force-dynamic";

interface ReconRow {
  id: number;
  account_code: string;
  account_name: string;
  as_of_date: string;
  statement_balance: number;
  gl_balance: number | null;
  difference: number | null;
  gl_last_journal: string | null;
  note: string | null;
}

export default async function BankPage({ searchParams }: { searchParams: Promise<{ outlet?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const management = user.role === "owner" || user.role === "direksi";
  if (!management) {
    return (
      <AppShell user={user} active="bank">
        <div className="card card-pad text-muted">Saldo bank hanya bisa dilihat owner dan direksi.</div>
      </AppShell>
    );
  }

  const params = await searchParams;
  const supabase = await createUserClient();
  const { data: outlets } = await supabase.from("outlets").select("id, name, company_id").order("name");
  const outlet = outlets?.find((o) => o.id === params.outlet) ?? outlets?.[0];
  if (!outlet) {
    return (
      <AppShell user={user} active="bank">
        <div className="card card-pad text-muted">Belum ada outlet.</div>
      </AppShell>
    );
  }

  const [{ data: accounts }, { data: recon, error }] = await Promise.all([
    supabase.from("coa_accounts").select("code, name").eq("company_id", outlet.company_id).eq("kpi_group", "bank").order("code_sort"),
    supabase.rpc("bank_reconciliation", { p_outlet: outlet.id }),
  ]);
  const rows = ((recon ?? []) as ReconRow[]).map((r) => ({
    ...r,
    statement_balance: Number(r.statement_balance),
    gl_balance: r.gl_balance === null ? null : Number(r.gl_balance),
    difference: r.difference === null ? null : Number(r.difference),
  }));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const td = "px-4 py-2.5 text-right tabular-nums";

  const matched = rows.filter((r) => r.gl_balance !== null && Math.abs(r.difference ?? 0) < 1).length;
  const withDiff = rows.filter((r) => r.gl_balance !== null && Math.abs(r.difference ?? 0) >= 1).length;

  return (
    <AppShell user={user} active="bank">
      <div className="space-y-6">
        <section>
          <p className="text-sm font-medium text-brand">{outlet.name}</p>
          <h1 className="mt-0.5 text-3xl font-semibold tracking-tight">Saldo bank</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Isi saldo akhir hari dari rekening koran atau m-banking. Sistem membandingkannya dengan saldo akun bank di General Ledger
            pada tanggal yang sama. Halaman ini hanya untuk owner dan direksi.
          </p>
        </section>

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="card card-pad lg:col-span-2">
            <h2 className="section-title">Tambah saldo</h2>
            {accounts?.length ? (
              <BankForm outletId={outlet.id} accounts={accounts} today={today} />
            ) : (
              <p className="mt-2 text-sm text-muted">Akun bank belum ada. Unggah General Ledger terlebih dahulu.</p>
            )}
          </div>
          <div className="card card-pad flex flex-col justify-between gap-4">
            <div className="flex items-center gap-2 text-sm text-muted">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
                <Icon name="bank" />
              </span>
              Ringkasan pencocokan
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-3xl font-semibold text-good">{matched}</div>
                <div className="text-xs text-muted">cocok</div>
              </div>
              <div>
                <div className={`text-3xl font-semibold ${withDiff ? "text-warn" : ""}`}>{withDiff}</div>
                <div className="text-xs text-muted">ada selisih</div>
              </div>
            </div>
            <p className="text-xs text-muted">Selisih biasanya berarti ada transaksi bank yang belum diinput di ESB, atau GL tanggal itu belum diunggah.</p>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="card-pad pb-3">
            <h2 className="section-title">Pencocokan saldo</h2>
            <p className="section-sub">Selisih = rekening koran − saldo GL.</p>
            {error && <p className="mt-2 text-sm text-bad">{error.message}</p>}
          </div>
          {rows.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-sm text-muted">Belum ada saldo yang diisi.</p>
          ) : (
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[680px] text-sm">
                <thead className="table-head bg-surface-2">
                  <tr className="border-b border-line">
                    <th className="px-4 text-left">Tanggal</th>
                    <th className="px-4 text-left">Rekening</th>
                    <th className="px-4 text-right">Rekening koran</th>
                    <th className="px-4 text-right">Saldo GL</th>
                    <th className="px-4 text-right">Selisih</th>
                    <th className="px-4 text-left">Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-line align-top last:border-0 hover:bg-surface-2">
                      <td className="px-4 py-2.5 whitespace-nowrap">{fullDate(r.as_of_date)}</td>
                      <td className="px-4 py-2.5">
                        {r.account_name}
                        {r.note && <div className="text-xs text-muted">{r.note}</div>}
                      </td>
                      <td className={td}>{rupiah(r.statement_balance)}</td>
                      <td className={td}>{rupiah(r.gl_balance)}</td>
                      <td className={`${td} font-medium`}>{rupiah(r.difference)}</td>
                      <td className="px-4 py-2.5">
                        <Status row={r} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <form action={deleteBankBalance}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-xs text-muted underline hover:text-bad">Hapus</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

function Status({ row }: { row: ReconRow }) {
  if (row.gl_balance === null) return <span className="badge-muted">GL bulan ini belum diunggah</span>;
  if (row.gl_last_journal && row.gl_last_journal < row.as_of_date)
    return <span className="badge-muted">GL baru s.d. {fullDate(row.gl_last_journal)}</span>;
  if (Math.abs(row.difference ?? 0) < 1) return <span className="badge-ok">Cocok</span>;
  return <span className="badge-warn">Ada selisih</span>;
}
