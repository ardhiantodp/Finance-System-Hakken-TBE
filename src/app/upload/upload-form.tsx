"use client";

import { Fragment, useRef, useState, useTransition } from "react";
import type { Analysis, Confirmation, SaveResult } from "@/lib/import/import-report";
import { confirmUpload, previewUpload } from "./actions";

const CONFIRM_TEXT: Record<Confirmation, string> = {
  shorter_period:
    "Periode file ini lebih pendek dari data yang sudah tersimpan. Saya yakin ingin menggantinya.",
  final_period: "Bulan ini sudah final. Saya (owner) setuju datanya diganti dengan file ini.",
};

const LABEL = { gl: "General Ledger", daily_sales: "Daily Sales Summary" } as const;

export function UploadForm({ isOwner }: { isOwner: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Confirmation[]>([]);
  const [pending, start] = useTransition();

  function formData() {
    const fd = new FormData();
    const f = fileRef.current?.files?.[0];
    if (f) fd.set("file", f);
    confirmed.forEach((c) => fd.append("confirm", c));
    return fd;
  }

  function reset() {
    setAnalysis(null);
    setResult(null);
    setError(null);
    setConfirmed([]);
  }

  function check() {
    reset();
    start(async () => {
      const res = await previewUpload(formData());
      if ("error" in res) setError(res.error);
      else setAnalysis(res.analysis);
    });
  }

  function save() {
    setError(null);
    start(async () => {
      const res = await confirmUpload(formData());
      if ("error" in res) return setError(res.error);
      setResult(res.result);
      setAnalysis(res.result.analysis);
      if (res.result.ok && fileRef.current) fileRef.current.value = "";
    });
  }

  const blockedForRole = analysis?.ownerOnly && !isOwner;
  const canSave =
    analysis?.ok && !blockedForRole && analysis.needsConfirmation.every((c) => confirmed.includes(c)) && !result?.ok;

  return (
    <section className="mt-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-lg font-semibold">1. Pilih file</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={reset}
          className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-2 file:text-sm dark:file:bg-neutral-800"
        />
        <button onClick={check} disabled={pending} className="btn-primary">
          {pending && !analysis ? "Memeriksa…" : "Periksa file"}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {analysis && (
        <div className="mt-6">
          <h2 className="text-lg font-semibold">2. Hasil pemeriksaan</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-neutral-500">Jenis report</dt>
            <dd>{analysis.kind ? LABEL[analysis.kind] : "Tidak dikenali"}</dd>
            {analysis.outlet && (<><dt className="text-neutral-500">Outlet</dt><dd>{analysis.outlet.name}</dd></>)}
            {analysis.periodStart && (
              <><dt className="text-neutral-500">Periode</dt><dd>{analysis.periodStart} s.d. {analysis.periodEnd}</dd></>
            )}
            {analysis.summary.map((s, i) => (
              <Fragment key={i}><dt className="text-neutral-500">{i === 0 ? "Isi" : ""}</dt><dd>{s}</dd></Fragment>
            ))}
          </dl>

          {analysis.checks.length > 0 && (
            <ul className="mt-4 space-y-2 text-sm">
              {analysis.checks.map((c, i) => (
                <li key={i}>
                  <span className={c.passed ? "text-green-700 dark:text-green-400" : c.severity === "error" ? "text-red-600" : "text-amber-600"}>
                    {c.passed ? "✓ Lolos" : c.severity === "error" ? "✗ Gagal" : "! Peringatan"}
                  </span>{" "}
                  <span className="font-medium">{c.id}</span> {c.title}
                  {c.details.length > 0 && (
                    <ul className="ml-5 mt-1 list-disc text-neutral-500">
                      {c.details.slice(0, 8).map((d, j) => <li key={j}>{d}</li>)}
                      {c.details.length > 8 && <li>dan {c.details.length - 8} lainnya</li>}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}

          {analysis.errors.length > 0 && (
            <div className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
              {analysis.errors.map((e, i) => <p key={i}>{e}</p>)}
            </div>
          )}

          {analysis.ok && analysis.replaces && (
            <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-300">
              Sudah ada data bulan ini (s.d. {analysis.replaces.periodEnd}). Menyimpan file ini akan menggantikannya.
            </p>
          )}
          {blockedForRole && (
            <p className="mt-4 text-sm text-red-600">Bulan ini sudah final. Hanya owner yang bisa mengganti datanya.</p>
          )}
          {analysis.ok && !blockedForRole && analysis.needsConfirmation.map((c) => (
            <label key={c} className="mt-3 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmed.includes(c)}
                onChange={(e) => setConfirmed((prev) => (e.target.checked ? [...prev, c] : prev.filter((x) => x !== c)))}
              />
              {CONFIRM_TEXT[c]}
            </label>
          ))}

          {analysis.ok && !result?.ok && (
            <div className="mt-6">
              <h2 className="text-lg font-semibold">3. Simpan</h2>
              <button onClick={save} disabled={!canSave || pending} className="btn-primary mt-3">
                {pending ? "Menyimpan…" : "Simpan ke database"}
              </button>
            </div>
          )}
          {result && (
            <p className={`mt-4 rounded-md p-3 text-sm ${result.ok ? "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"}`}>
              {result.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
