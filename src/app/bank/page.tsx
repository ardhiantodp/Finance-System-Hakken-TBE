import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { fullDate, rupiah } from "@/lib/format";
import { createUserClient } from "@/lib/supabase/server";
import { AppNav } from "../app-nav";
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
      <main className="mx-auto max-w-5xl px-4 py-8">
        <AppNav user={user} active="bank" />
        <p className="mt-6 text-neutral-600 dark:text-neutral-300">Saldo bank hanya bisa dilihat owner dan direksi.</p>
      </main>
    );
  }

  const params = await searchParams;
  const supabase = await createUserClient();
  const { data: outlets } = await supabase.from("outlets").select("id, name, company_id").order("name");
  const outlet = outlets?.find((o) => o.id === params.outlet) ?? outlets?.[0];
  if (!outlet) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <AppNav user={user} active="bank" />
        <p className="mt-6 text-neutral-600">Belum ada outlet.</p>
      </main>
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
  const td = "py-1.5 pl-3 text-right tabular-nums";

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AppNav user={user} active="bank" />
      <h1 className="mt-6 text-2xl font-semibold">Saldo bank · {outlet.name}</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Isi saldo akhir hari dari rekening koran atau m-banking. Sistem membandingkannya dengan saldo akun bank di General Ledger
        pada tanggal yang sama. Halaman ini hanya untuk owner dan direksi.
      </p>

      {accounts?.length ? (
        <BankForm outletId={outlet.id} accounts={accounts} today={today} />
      ) : (
        <p className="mt-4 text-sm text-neutral-500">Akun bank belum ada. Unggah General Ledger terlebih dahulu.</p>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Pencocokan saldo</h2>
        {error && <p className="mt-2 text-sm text-red-600">{error.message}</p>}
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-500">Belum ada saldo yang diisi.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-neutral-500">
                <tr className="border-b border-neutral-200 dark:border-neutral-800">
                  <th className="py-2 pr-3 text-left font-medium">Tanggal</th>
                  <th className="py-2 pr-3 text-left font-medium">Rekening</th>
                  <th className="py-2 pl-3 text-right font-medium">Rekening koran</th>
                  <th className="py-2 pl-3 text-right font-medium">Saldo GL</th>
                  <th className="py-2 pl-3 text-right font-medium">Selisih</th>
                  <th className="py-2 pl-3 text-left font-medium">Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-neutral-100 align-top dark:border-neutral-900">
                    <td className="py-1.5 pr-3 whitespace-nowrap">{fullDate(r.as_of_date)}</td>
                    <td className="py-1.5 pr-3">
                      {r.account_name}
                      {r.note && <div className="text-xs text-neutral-500">{r.note}</div>}
                    </td>
                    <td className={td}>{rupiah(r.statement_balance)}</td>
                    <td className={td}>{rupiah(r.gl_balance)}</td>
                    <td className={td}>{rupiah(r.difference)}</td>
                    <td className="py-1.5 pl-3 text-sm">
                      <Status row={r} />
                    </td>
                    <td className="py-1.5 pl-3">
                      <form action={deleteBankBalance}>
                        <input type="hidden" name="id" value={r.id} />
                        <button className="text-xs text-neutral-500 underline">Hapus</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-neutral-500">
          Selisih = rekening koran − saldo GL. Selisih biasanya berarti ada transaksi bank yang belum diinput di ESB, atau GL
          tanggal itu belum diunggah.
        </p>
      </section>
    </main>
  );
}

function Status({ row }: { row: ReconRow }) {
  if (row.gl_balance === null) return <span className="badge-muted">GL bulan ini belum diunggah</span>;
  if (row.gl_last_journal && row.gl_last_journal < row.as_of_date)
    return <span className="badge-muted">GL baru s.d. {fullDate(row.gl_last_journal)}</span>;
  if (Math.abs(row.difference ?? 0) < 1) return <span className="badge-ok">Cocok</span>;
  return <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">Ada selisih</span>;
}
