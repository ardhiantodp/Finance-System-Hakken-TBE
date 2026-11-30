"use client";

import { useActionState } from "react";
import { saveBankBalance, type BankFormState } from "./actions";

export function BankForm({ outletId, accounts, today }: { outletId: string; accounts: { code: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState<BankFormState, FormData>(saveBankBalance, null);
  return (
    <form action={action} className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
      <input type="hidden" name="outlet" value={outletId} />
      <label className="text-sm">
        Rekening
        <select name="account" className="input mt-1" required>
          {accounts.map((a) => (
            <option key={a.code} value={a.code}>{a.name} ({a.code})</option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Tanggal saldo (akhir hari)
        <input type="date" name="date" defaultValue={today} className="input mt-1" required />
      </label>
      <label className="text-sm">
        Saldo di rekening koran (Rp)
        <input name="amount" inputMode="decimal" placeholder="174.624.844,50" className="input mt-1" required />
      </label>
      <label className="text-sm">
        Catatan (opsional)
        <input name="note" className="input mt-1" placeholder="misalnya: dari mutasi m-banking" />
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Menyimpan…" : "Simpan saldo"}</button>
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
        {state?.ok && <span className="text-sm text-green-700 dark:text-green-400">{state.ok}</span>}
      </div>
    </form>
  );
}
