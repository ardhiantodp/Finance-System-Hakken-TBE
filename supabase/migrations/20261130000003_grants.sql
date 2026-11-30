-- Hak akses tabel untuk Data API Supabase.
-- Project Supabase baru tidak lagi otomatis memberi hak akses ke tabel di schema public,
-- jadi hak akses ditulis eksplisit di sini. Yang boleh dibaca tetap dibatasi oleh RLS.

-- Server (service role): akses penuh, dipakai halaman upload.
grant usage on schema public to service_role, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Pengguna yang login: hanya membaca; baris yang terlihat diatur oleh policy RLS.
grant select on all tables in schema public to authenticated;
grant insert, update, delete on day_notes to authenticated;

-- Pengunjung tanpa login (anon): tidak ada akses ke tabel.
revoke all on all tables in schema public from anon;

-- Fungsi impor tetap hanya untuk service role (lihat migrasi 20261130000002).
