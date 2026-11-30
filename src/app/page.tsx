import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <h1 className="text-2xl font-semibold">Sistem Keuangan TBE</h1>
      <p className="mt-4 text-neutral-600 dark:text-neutral-300">
        Monitoring keuangan outlet PT Triniti Beverage Eterna berdasarkan report ESB.
      </p>
      <ul className="mt-8 space-y-2">
        <li>
          <Link href="/upload" className="font-medium underline">Upload report ESB</Link>
          <span className="text-neutral-500"> · General Ledger dan Daily Sales Summary</span>
        </li>
      </ul>
      <p className="mt-8 text-sm text-neutral-500">Dashboard menyusul di tahap berikutnya.</p>
    </main>
  );
}
