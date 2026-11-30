# Sistem Keuangan TBE

Sistem monitoring keuangan untuk outlet di bawah PT Triniti Beverage Eterna, berbasis report ESB.
Sistem ini hanya membaca dan mengolah report ESB; tidak dipakai untuk membuat transaksi.

Stack: Next.js (App Router, TypeScript) di Vercel + Supabase (PostgreSQL, Auth, Storage).

## Status

**Tahap 1 (fondasi)**

- `supabase/migrations/` — tabel master (perusahaan, brand, outlet, akun, vendor), import batch,
  General Ledger, Daily Sales Summary, status periode, catatan tanggal, dan role pengguna dengan Row Level Security.
- `src/lib/esb/` — pembaca file Excel ESB dan parser untuk General Ledger dan Daily Sales Summary.
- `src/lib/validation/` — pengecekan otomatis V1–V6 sesuai dokumen desain.
- `scripts/check-reports.ts` — cek file ESB di komputer tanpa database.

Tahap berikutnya: upload ke Supabase, report menu/per jam/P&L/Balance Sheet/POS bulanan, lalu dashboard.

## Menjalankan

```bash
npm install
npm test                 # unit test (data sintetis)
npm run typecheck
npm run check:reports -- "General Ledger Report.xlsx" "Daily Sales Summary Report.xlsx"
```

Untuk menguji dengan report asli, simpan file di folder lokal (misalnya `fixtures/`, yang diabaikan git) lalu:

```bash
ESB_FIXTURES_DIR=fixtures npm test
```

**Jangan commit report ESB asli.** File `.xlsx` dan `.pdf` sudah diabaikan oleh `.gitignore`.

## Pengaturan ekspor ESB

| Report | Periode | Filter |
| --- | --- | --- |
| General Ledger | tgl 1 bulan berjalan s.d. kemarin | Branch per outlet, Account All, Debit Credit all |
| Daily Sales Summary | tgl 1 bulan berjalan s.d. kemarin | Sales Type: Sales, Mode: Date |

## Database

Migrasi dijalankan dengan Supabase CLI (`supabase db push`) setelah project Supabase dibuat.
Kunci akses disimpan sebagai environment variable (lihat `.env.example`), tidak pernah di repository.
