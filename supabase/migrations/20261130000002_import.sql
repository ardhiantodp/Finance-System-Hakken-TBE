-- Tahap 2: impor report ESB lewat halaman upload.
-- Setiap impor berjalan dalam satu transaksi: batch baru dibuat, data dimasukkan, lalu batch lama
-- untuk jenis report, outlet dan bulan yang sama diganti (status 'superseded'). Kalau satu langkah
-- gagal, tidak ada yang tersimpan.

-- ---------------------------------------------------------------------------
-- Penyimpanan file asli (private, hanya server yang bisa membaca/menulis)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('esb-reports', 'esb-reports', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Pengecekan bersama sebelum impor
-- ---------------------------------------------------------------------------

create or replace function _prepare_import(p_batch jsonb, p_confirm_final boolean)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_type report_type := (p_batch ->> 'report_type')::report_type;
  v_outlet uuid := (p_batch ->> 'outlet_id')::uuid;
  v_start date := (p_batch ->> 'period_start')::date;
  v_end date := (p_batch ->> 'period_end')::date;
begin
  if extract(day from v_start) <> 1 or date_trunc('month', v_start) <> date_trunc('month', v_end) then
    raise exception 'Periode harus mulai tanggal 1 dan berada dalam satu bulan.' using errcode = 'P0001';
  end if;

  if exists (select 1 from import_batches
             where file_hash = p_batch ->> 'file_hash' and status <> 'rejected') then
    raise exception 'File ini sudah pernah diunggah.' using errcode = 'P0001';
  end if;

  if exists (select 1 from period_status
             where outlet_id = v_outlet and period_month = v_start and status = 'final')
     and not coalesce(p_confirm_final, false) then
    raise exception 'Bulan ini sudah final. Perlu konfirmasi owner untuk mengganti datanya.' using errcode = 'P0001';
  end if;

  -- Batch lama diganti sebelum batch baru diaktifkan (indeks unik hanya mengizinkan satu yang aktif).
  update import_batches set status = 'superseded'
  where report_type = v_type and outlet_id = v_outlet and period_start = v_start and status = 'active';

  insert into import_batches (
    report_type, outlet_id, period_start, period_end, esb_generated_at, esb_generated_by,
    esb_file_name, file_hash, storage_path, uploaded_by, status, validation_summary
  ) values (
    v_type, v_outlet, v_start, v_end,
    (p_batch ->> 'esb_generated_at')::timestamptz,
    p_batch ->> 'esb_generated_by',
    p_batch ->> 'esb_file_name',
    p_batch ->> 'file_hash',
    p_batch ->> 'storage_path',
    (p_batch ->> 'uploaded_by')::uuid,
    'active',
    p_batch -> 'validation_summary'
  ) returning id into v_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- General Ledger
-- ---------------------------------------------------------------------------

create or replace function import_gl(
  p_batch jsonb,        -- data import_batches
  p_accounts jsonb,     -- [{code, name}]
  p_opening jsonb,      -- [{account_code, opening_date, debit_cumulative, credit_cumulative, balance}]
  p_entries jsonb,      -- [{account_code, journal_date, ..., vendor_name, source_row}]
  p_confirm_final boolean default false
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_outlet uuid := (p_batch ->> 'outlet_id')::uuid;
  v_company uuid;
  v_month date := date_trunc('month', (p_batch ->> 'period_start')::date)::date;
  v_new_accounts int;
  v_entries int;
begin
  select company_id into v_company from outlets where id = v_outlet;
  if v_company is null then
    raise exception 'Outlet tidak ditemukan.' using errcode = 'P0001';
  end if;

  v_id := _prepare_import(p_batch, p_confirm_final);

  -- Akun baru didaftarkan; nama akun mengikuti ESB terbaru.
  with ins as (
    insert into coa_accounts (company_id, code, name, level)
    select v_company, a ->> 'code', a ->> 'name', array_length(string_to_array(a ->> 'code', ' '), 1)
    from jsonb_array_elements(p_accounts) a
    on conflict (company_id, code) do update set name = excluded.name
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into v_new_accounts from ins;

  insert into vendors (company_id, name, first_seen)
  select v_company, e ->> 'vendor_name', min((e ->> 'journal_date')::date)
  from jsonb_array_elements(p_entries) e
  where coalesce(e ->> 'vendor_name', '') <> ''
  group by e ->> 'vendor_name'
  on conflict (company_id, name) do update
    set first_seen = least(vendors.first_seen, excluded.first_seen);

  insert into gl_opening_balances (
    import_batch_id, outlet_id, account_code, period_month, opening_date,
    debit_cumulative, credit_cumulative, balance
  )
  select v_id, v_outlet, o ->> 'account_code', v_month, (o ->> 'opening_date')::date,
         (o ->> 'debit_cumulative')::numeric, (o ->> 'credit_cumulative')::numeric, (o ->> 'balance')::numeric
  from jsonb_array_elements(p_opening) o;

  insert into gl_entries (
    import_batch_id, outlet_id, account_code, journal_date, created_date, created_by,
    reference_number, transaction_type, notes, gl_info, additional_info,
    debit, credit, running_balance, vendor_id, source_row
  )
  select v_id, v_outlet, e ->> 'account_code', (e ->> 'journal_date')::date, (e ->> 'created_date')::date,
         e ->> 'created_by', e ->> 'reference_number', e ->> 'transaction_type', e ->> 'notes',
         e ->> 'gl_info', e ->> 'additional_info',
         (e ->> 'debit')::numeric, (e ->> 'credit')::numeric, (e ->> 'running_balance')::numeric,
         v.id, (e ->> 'source_row')::int
  from jsonb_array_elements(p_entries) e
  left join vendors v on v.company_id = v_company and v.name = e ->> 'vendor_name';
  get diagnostics v_entries = row_count;

  insert into period_status (outlet_id, period_month) values (v_outlet, v_month)
  on conflict do nothing;

  return jsonb_build_object('batch_id', v_id, 'entries', v_entries, 'new_accounts', v_new_accounts);
end;
$$;

-- ---------------------------------------------------------------------------
-- Daily Sales Summary
-- ---------------------------------------------------------------------------

create or replace function import_daily_sales(
  p_batch jsonb,
  p_days jsonb,         -- [{sales_date, sales_total, ..., pax, bills}]
  p_confirm_final boolean default false
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_outlet uuid := (p_batch ->> 'outlet_id')::uuid;
  v_days int;
begin
  v_id := _prepare_import(p_batch, p_confirm_final);

  insert into pos_daily_sales (
    import_batch_id, outlet_id, sales_date, non_sales_total, sales_total, discount_total,
    voucher_discount, net_sales, service_charge, tax, vat, delivery_cost, order_fee,
    platform_fee, rounding, grand_total, pax, bills
  )
  select v_id, v_outlet, (d ->> 'sales_date')::date,
         (d ->> 'non_sales_total')::numeric, (d ->> 'sales_total')::numeric, (d ->> 'discount_total')::numeric,
         (d ->> 'voucher_discount')::numeric, (d ->> 'net_sales')::numeric, (d ->> 'service_charge')::numeric,
         (d ->> 'tax')::numeric, (d ->> 'vat')::numeric, (d ->> 'delivery_cost')::numeric,
         (d ->> 'order_fee')::numeric, (d ->> 'platform_fee')::numeric, (d ->> 'rounding')::numeric,
         (d ->> 'grand_total')::numeric, (d ->> 'pax')::int, (d ->> 'bills')::int
  from jsonb_array_elements(p_days) d;
  get diagnostics v_days = row_count;

  insert into period_status (outlet_id, period_month)
  values (v_outlet, date_trunc('month', (p_batch ->> 'period_start')::date)::date)
  on conflict do nothing;

  return jsonb_build_object('batch_id', v_id, 'days', v_days);
end;
$$;

-- Hanya server (service role) yang boleh menjalankan impor.
revoke all on function _prepare_import(jsonb, boolean) from public, anon, authenticated;
revoke all on function import_gl(jsonb, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
revoke all on function import_daily_sales(jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function _prepare_import(jsonb, boolean) to service_role;
grant execute on function import_gl(jsonb, jsonb, jsonb, jsonb, boolean) to service_role;
grant execute on function import_daily_sales(jsonb, jsonb, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Data aktif: hanya baris dari batch berstatus 'active'
-- ---------------------------------------------------------------------------

create view gl_entries_active with (security_invoker = true) as
  select e.* from gl_entries e
  join import_batches b on b.id = e.import_batch_id and b.status = 'active';

create view gl_opening_balances_active with (security_invoker = true) as
  select o.* from gl_opening_balances o
  join import_batches b on b.id = o.import_batch_id and b.status = 'active';

create view pos_daily_sales_active with (security_invoker = true) as
  select s.* from pos_daily_sales s
  join import_batches b on b.id = s.import_batch_id and b.status = 'active';
