import Link from "next/link";
import { canUpload, getCurrentUser } from "@/lib/auth";
import { REPORT_LABEL } from "@/lib/import/import-report";
import { createAdminClient } from "@/lib/supabase/admin";
import { signOut } from "../login/actions";
import { UploadForm } from "./upload-form";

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
        <h1 className="text-2xl font-semibold">Upload report ESB</h1>
        {user?.configError ? (
          <p className="mt-4 text-red-600">{user.configError}</p>
        ) : (
          <p className="mt-4 text-neutral-600 dark:text-neutral-300">
            Akun {user?.email} belum punya akses upload. Hanya owner dan direksi yang bisa mengunggah report.
          </p>
        )}
        <form action={signOut} className="mt-6">
          <button className="btn-secondary">Keluar</button>
        </form>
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
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <Link href="/" className="text-sm text-neutral-500 hover:underline">Sistem Keuangan TBE</Link>
          <h1 className="text-2xl font-semibold">Upload report ESB</h1>
        </div>
        <form action={signOut} className="text-sm text-neutral-500">
          {user?.email} ({user?.role}) ·{" "}
          <button className="underline">Keluar</button>
        </form>
      </header>

      <section className="mt-6 rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-300">
        <p className="font-medium text-neutral-800 dark:text-neutral-100">Cara ekspor dari ESB</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li><b>General Ledger</b>: periode tanggal 1 bulan berjalan s.d. kemarin, Branch per outlet, Account All.</li>
          <li><b>Daily Sales Summary</b>: periode sama, Sales Type <i>Sales</i>, Mode <i>Date</i>.</li>
          <li>Unggah file .xlsx satu per satu. File baru untuk bulan yang sama otomatis menggantikan data sebelumnya.</li>
        </ul>
      </section>

      <UploadForm isOwner={user?.role === "owner"} />

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Riwayat upload</h2>
        {batches.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-500">Belum ada report yang diunggah.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-neutral-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Report</th>
                  <th className="py-2 pr-4 font-medium">Outlet</th>
                  <th className="py-2 pr-4 font-medium">Periode</th>
                  <th className="py-2 pr-4 font-medium">Diunggah</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-t border-neutral-200 dark:border-neutral-800">
                    <td className="py-2 pr-4">{REPORT_LABEL[b.report_type] ?? b.report_type}</td>
                    <td className="py-2 pr-4">{b.outlets?.name}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{fmtDate(b.period_start)} – {fmtDate(b.period_end)}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{fmtDateTime(b.uploaded_at)}</td>
                    <td className="py-2">
                      <span className={b.status === "active" ? "badge-ok" : "badge-muted"}>{STATUS_LABEL[b.status] ?? b.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function fmtDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
}
