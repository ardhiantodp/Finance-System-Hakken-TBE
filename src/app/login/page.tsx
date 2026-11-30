"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

export default function LoginPage() {
  const [error, action, pending] = useActionState(signIn, null);
  return (
    <main className="grid min-h-screen place-items-center px-4 py-16">
      <div className="card w-full max-w-sm p-8">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-sm font-bold text-brand-ink">TBE</span>
        <div>
          <h1 className="text-xl font-semibold">Masuk</h1>
          <p className="text-sm text-muted">Sistem Keuangan TBE</p>
        </div>
      </div>
      <form action={action} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-sm font-medium">Email</span>
          <input name="email" type="email" required autoComplete="email" className="input mt-1" />
        </label>
        <label className="block">
          <span className="text-sm font-medium">Password</span>
          <input name="password" type="password" required autoComplete="current-password" className="input mt-1" />
        </label>
        {error && <p className="text-sm text-bad">{error}</p>}
        <button type="submit" disabled={pending} className="btn-primary w-full">
          {pending ? "Memproses…" : "Masuk"}
        </button>
      </form>
      </div>
    </main>
  );
}
