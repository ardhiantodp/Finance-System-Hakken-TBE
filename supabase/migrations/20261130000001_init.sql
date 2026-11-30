-- Tahap 1: fondasi database Sistem Keuangan TBE
-- Master data, import batches, General Ledger, Daily Sales Summary, status periode, akses.
-- Semua nilai uang memakai numeric(18,4) agar desimal HPP dari ESB tidak hilang.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Master data
-- ---------------------------------------------------------------------------

create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  parent_company_id uuid references companies (id),
  esb_company_name text unique,            -- nama perusahaan persis seperti di header report ESB
  created_at timestamptz not null default now()
);

create table brands (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table outlets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies (id),
  brand_id uuid not null references brands (id),
  name text not null unique,
  esb_branch_name text not null,           -- nama branch di ESB, misalnya "Hakken"
  opened_at date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, esb_branch_name)
);

create type account_class as enum (
  'asset', 'liability', 'equity', 'revenue', 'contra_revenue', 'cogs',
  'opex', 'other_income_expense', 'depreciation', 'tax'
);

create table coa_accounts (
  company_id uuid not null references companies (id),
  code text not null,                      -- format ESB dengan spasi: '1 1 02 01'
  code_sort text generated always as (replace(code, ' ', '')) stored,
  name text not null,
  level smallint,                          -- 1-4 seperti di Balance Sheet ESB
  parent_code text,
  account_class account_class,             -- diisi saat pemetaan; null = belum dipetakan
  normal_balance text check (normal_balance in ('debit', 'credit')),
  report_line text,                        -- Sales, Discount, COGS, Operational Expense, ...
  kpi_group text,                          -- sales_food, cogs_food, labor, payment_fee, ...
  is_restricted boolean not null default false,  -- true = hanya owner/direksi (dividen, ekuitas)
  created_at timestamptz not null default now(),
  primary key (company_id, code)
);

create table vendors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies (id),
  name text not null,
  first_seen date,
  unique (company_id, name)
);

-- ---------------------------------------------------------------------------
-- Import batches: satu file yang diunggah = satu batch
-- ---------------------------------------------------------------------------

create type report_type as enum (
  'gl', 'daily_sales', 'menu_recap', 'menu_hourly', 'pnl', 'balance_sheet', 'pos_monthly'
);

create type import_status as enum ('parsing', 'validating', 'active', 'rejected', 'superseded');

create table import_batches (
  id uuid primary key default gen_random_uuid(),
  report_type report_type not null,
  outlet_id uuid not null references outlets (id),
  period_start date not null,
  period_end date not null,
  esb_generated_at timestamptz,
  esb_generated_by text,
  esb_file_name text,
  file_hash text not null,
  storage_path text,
  uploaded_by uuid references auth.users (id),
  uploaded_at timestamptz not null default now(),
  status import_status not null default 'parsing',
  validation_summary jsonb,
  check (period_end >= period_start)
);

-- File yang sama persis tidak boleh diunggah dua kali.
create unique index import_batches_file_hash_key on import_batches (file_hash)
  where status <> 'rejected';

-- Hanya satu batch aktif untuk satu jenis report, outlet dan periode awal.
create unique index import_batches_one_active
  on import_batches (report_type, outlet_id, period_start)
  where status = 'active';

-- ---------------------------------------------------------------------------
-- General Ledger
-- ---------------------------------------------------------------------------

create table gl_opening_balances (
  id bigint generated always as identity primary key,
  import_batch_id uuid not null references import_batches (id) on delete cascade,
  outlet_id uuid not null references outlets (id),
  account_code text not null,
  period_month date not null,              -- tanggal 1 bulan periode
  opening_date date not null,              -- tanggal baris Opening Balance di ESB (mis. 30-09-2026)
  debit_cumulative numeric(18,4) not null default 0,   -- akumulasi sejak awal pembukuan, BUKAN mutasi
  credit_cumulative numeric(18,4) not null default 0,
  balance numeric(18,4) not null,          -- Dr - Cr
  unique (import_batch_id, account_code)
);

create table gl_entries (
  id bigint generated always as identity primary key,
  import_batch_id uuid not null references import_batches (id) on delete cascade,
  outlet_id uuid not null references outlets (id),
  account_code text not null,
  journal_date date not null,
  created_date date,
  created_by text,
  reference_number text,
  transaction_type text not null,
  notes text,
  gl_info text,
  additional_info text,
  debit numeric(18,4) not null default 0,
  credit numeric(18,4) not null default 0,
  running_balance numeric(18,4),
  vendor_id uuid references vendors (id),
  source_row integer not null              -- nomor baris di file Excel, untuk penelusuran
);

create index gl_entries_lookup on gl_entries (outlet_id, journal_date, account_code);
create index gl_entries_batch on gl_entries (import_batch_id);

-- ---------------------------------------------------------------------------
-- POS: Daily Sales Summary
-- ---------------------------------------------------------------------------

create table pos_daily_sales (
  id bigint generated always as identity primary key,
  import_batch_id uuid not null references import_batches (id) on delete cascade,
  outlet_id uuid not null references outlets (id),
  sales_date date not null,
  non_sales_total numeric(18,4) not null default 0,
  sales_total numeric(18,4) not null default 0,
  discount_total numeric(18,4) not null default 0,
  voucher_discount numeric(18,4) not null default 0,
  net_sales numeric(18,4) not null default 0,
  service_charge numeric(18,4) not null default 0,
  tax numeric(18,4) not null default 0,
  vat numeric(18,4) not null default 0,
  delivery_cost numeric(18,4) not null default 0,
  order_fee numeric(18,4) not null default 0,
  platform_fee numeric(18,4) not null default 0,
  rounding numeric(18,4) not null default 0,
  grand_total numeric(18,4) not null default 0,
  pax integer not null default 0,
  bills integer not null default 0,
  unique (import_batch_id, sales_date)
);

-- ---------------------------------------------------------------------------
-- Status periode dan catatan tanggal
-- ---------------------------------------------------------------------------

create table period_status (
  outlet_id uuid not null references outlets (id),
  period_month date not null,
  status text not null default 'open' check (status in ('open', 'closing', 'final')),
  finalized_at timestamptz,
  finalized_by uuid references auth.users (id),
  primary key (outlet_id, period_month)
);

create table day_notes (
  outlet_id uuid not null references outlets (id),
  note_date date not null,
  note text not null,                      -- misalnya: "booking satu meja besar"
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (outlet_id, note_date)
);

-- ---------------------------------------------------------------------------
-- Akses pengguna
-- ---------------------------------------------------------------------------

create type app_role as enum ('owner', 'direksi', 'manager');

create table user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role app_role not null,
  outlet_ids uuid[] not null default '{}'  -- hanya dipakai untuk manager
);

create or replace function current_app_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from user_roles where user_id = auth.uid()
$$;

create or replace function is_management() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(current_app_role() in ('owner', 'direksi'), false)
$$;

create or replace function can_see_outlet(p_outlet uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_management()
      or exists (select 1 from user_roles
                 where user_id = auth.uid() and role = 'manager' and p_outlet = any (outlet_ids))
$$;

-- RLS aktif di semua tabel. Penulisan data impor dilakukan oleh server (service role),
-- yang tidak terkena RLS. Pengguna biasa hanya membaca.
alter table companies enable row level security;
alter table brands enable row level security;
alter table outlets enable row level security;
alter table coa_accounts enable row level security;
alter table vendors enable row level security;
alter table import_batches enable row level security;
alter table gl_opening_balances enable row level security;
alter table gl_entries enable row level security;
alter table pos_daily_sales enable row level security;
alter table period_status enable row level security;
alter table day_notes enable row level security;
alter table user_roles enable row level security;

create policy read_companies on companies for select using (current_app_role() is not null);
create policy read_brands on brands for select using (current_app_role() is not null);
create policy read_outlets on outlets for select using (can_see_outlet(id));
create policy read_coa on coa_accounts for select
  using (current_app_role() is not null and (not is_restricted or is_management()));
create policy read_vendors on vendors for select using (current_app_role() is not null);
create policy read_batches on import_batches for select using (is_management());

-- Manager tidak boleh melihat GL mentah: dividen, ekuitas dan saldo bank ada di sana.
-- Manager membaca KPI lewat view yang dibuat di tahap berikutnya.
create policy read_gl_opening on gl_opening_balances for select using (is_management());
create policy read_gl on gl_entries for select using (is_management());

create policy read_daily_sales on pos_daily_sales for select using (can_see_outlet(outlet_id));
create policy read_period_status on period_status for select using (can_see_outlet(outlet_id));
create policy read_day_notes on day_notes for select using (can_see_outlet(outlet_id));
create policy write_day_notes on day_notes for all using (is_management()) with check (is_management());
create policy read_own_role on user_roles for select using (user_id = auth.uid() or current_app_role() = 'owner');

-- ---------------------------------------------------------------------------
-- Data awal
-- ---------------------------------------------------------------------------

insert into companies (name, esb_company_name) values ('PT Triniti Beverage Eterna', null);
insert into companies (name, parent_company_id, esb_company_name)
  select 'CV Rokalindo Kagumi Jaya', id, 'CV Rokalindo Kagumi Jaya'
  from companies where name = 'PT Triniti Beverage Eterna';
insert into brands (name) values ('Hakken');
insert into outlets (company_id, brand_id, name, esb_branch_name)
  select c.id, b.id, 'Hakken Galaxy', 'Hakken'
  from companies c, brands b
  where c.name = 'CV Rokalindo Kagumi Jaya' and b.name = 'Hakken';
