import { canUpload, getCurrentUser } from "@/lib/auth";
import { REPORT_LABEL } from "@/lib/import/import-report";
import { createAdminClient } from "@/lib/supabase/admin";
import { signOut } from "../login/actions";
import { UploadForm } from "./upload-form";
import { AppShell } from "../app-nav";
import { Icon } from "../icons";

export const dynamic = "force-dynamic";

interface BatchRow {
  id: string;
  report_type: "gl" | "daily_sales";
  period_start: string;
  period_end: string;
  esb_file_name: string | null;
  uploaded_at: string;
  status: string;
  outlets: { name: string } | null;
}

const STATUS_LABEL: Record<string, string> = {
  active: "Aktif",
  superseded: "Diganti",
  rejected: "Ditolak",
};

export default async function UploadPage() {
  const user = await getCurrentUser();
  if (!canUpload(user)) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="card card-pad">
        <h1 className="text-2xl font-semibold">Upload report ESB</h1>
        {user?.configError ? (
          <p className="mt-4 text-bad">{user.configError}</p>
        ) : (
          <p className="mt-4 text-muted">
            Akun {user?.email} belum punya akses upload. Hanya owner dan direksi yang bisa mengunggah report.
          </p>
        )}
        <form action={signOut} className="mt-6">
          <button className="btn-secondary">Keluar</button>
        </form>
        </div>
      </main>
    );
  }

  const { data } = await createAdminClient()
    .from("import_batches")
    .select("id, report_type, period_start, period_end, esb_file_name, uploaded_at, status, outlets(name)")
    .order("uploaded_at", { ascending: false })
    .limit(20);
  const batches = (data ?? []) as unknown as BatchRow[];

  return (
    <AppShell user={user!} active="upload">
      <div className="space-y-6">
        <section>
          <h1 className="text-3xl font-semibold tracking-tight">Upload report ESB</h1>
          <p className="mt-2 text-sm text-muted">Data baru langsung masuk ke dashboard setelah lolos pemeriksaan.</p>
        </section>

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <UploadForm isOwner={user?.role === "owner"} />
          </div>
          <div className="card card-pad text-sm">
            <div className="flex items-center gap-2 font-medium">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
                <Icon name="upload" />
              </span>
              Cara ekspor dari ESB
            </div>
            <ul className="mt-3 space-y-3 text-muted">
              <li><b className="text-foreground">General Ledger</b>: periode tanggal 1 bulan berjalan s.d. kemarin, Branch per outlet, Account All.</li>
              <li><b className="text-foreground">Daily Sales Summary</b>: periode sama, Sales Type <i>Sales</i>, Mode <i>Date</i>.</li>
              <li>Unggah file .xlsx satu per satu. File baru untuk bulan yang sama otomatis menggantikan data sebelumnya.</li>
            </ul>
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="card-pad pb-3">
            <h2 className="section-title">Riwayat upload</h2>
          </div>
          {batches.length === 0 ? (
            <p className="border-t border-line px-5 py-6 text-sm text-muted">Belum ada report yang diunggah.</p>
          ) : (
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="table-head bg-surface-2">
                  <tr className="border-b border-line">
                    <th className="px-4">Report</th>
                    <th className="px-4">Outlet</th>
                    <th className="px-4">Periode</th>
                    <th className="px-4">Diunggah</th>
                    <th className="px-4">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                      <td className="px-4 py-2.5 font-medium">{REPORT_LABEL[b.report_type] ?? b.report_type}</td>
                      <td className="px-4 py-2.5">{b.outlets?.name}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(b.period_start)} – {fmtDate(b.period_end)}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-muted">{fmtDateTime(b.uploaded_at)}</td>
                      <td className="px-4 py-2.5">
                        <span className={b.status === "active" ? "badge-ok" : "badge-muted"}>{STATUS_LABEL[b.status] ?? b.status}</span>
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

function fmtDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
}
