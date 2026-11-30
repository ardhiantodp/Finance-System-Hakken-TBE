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

**Tahap 2 (upload)**

- `/login` — masuk dengan akun Supabase Auth. Role diatur di tabel `user_roles`.
- `/upload` — owner/direksi mengunggah General Ledger atau Daily Sales Summary (.xlsx).
  Alurnya: periksa file (V1–V6 + perbandingan dengan data yang sudah tersimpan) → simpan.
  File baru untuk bulan yang sama menggantikan data lama (batch lama menjadi `superseded`).
  Bulan yang sudah `final` hanya bisa diganti owner dengan konfirmasi.
- `src/lib/import/` — logika periksa dan simpan, dipakai halaman upload dan `npm run import:reports`.
- `supabase/migrations/…_import.sql` — fungsi `import_gl` / `import_daily_sales` (satu transaksi),
  view `*_active`, dan bucket Storage `esb-reports` untuk arsip file asli.

**Tahap 3 (dashboard)**

- `/dashboard` — KPI bulan berjalan per outlet: penjualan dan growth vs periode tanggal yang sama bulan lalu,
  bill dan rata-rata per bill, HPP %, margin kotor, biaya tenaga kerja (sesuai tanggal jurnal di ESB, tidak
  dibagi rata per hari), grafik penjualan harian, rincian per hari, dan laba rugi (owner/direksi).
- `/bank` — owner/direksi mengisi saldo rekening koran; sistem membandingkannya dengan saldo GL di tanggal yang sama.
- `supabase/migrations/…_dashboard.sql` — pemetaan akun (kelas akun, kelompok KPI), fungsi `dashboard_daily`,
  `dashboard_pnl`, `bank_reconciliation`, dan tabel `bank_balance_snapshots`. Fungsi memeriksa role di database:
  manager tidak menerima laba bersih, biaya lain, dividen, maupun saldo bank.
- `src/lib/dashboard/` — rumus KPI (dengan unit test).

Tahap berikutnya: report menu/per jam/P&L/Balance Sheet/POS bulanan, input biaya manual, depresiasi, dan target.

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

Migrasi dijalankan dengan Supabase CLI (`supabase db push`), atau dengan menempel isi file
`supabase/migrations/*.sql` secara berurutan di Supabase SQL Editor.

Environment variable yang dibutuhkan aplikasi (Vercel):

| Nama | Isi |
| --- | --- |
| `SUPABASE_URL` | URL project, misalnya `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | kunci service role (rahasia, hanya dipakai di server) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | kunci anon / publishable (untuk login) |

Impor dari command line (tanpa halaman upload):

```bash
npm run import:reports -- --dry-run "General Ledger Report.xlsx"   # hanya periksa
npm run import:reports -- "General Ledger Report.xlsx" "Daily Sales Summary Report.xlsx"
```
Kunci akses disimpan sebagai environment variable (lihat `.env.example`), tidak pernah di repository.
