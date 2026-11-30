-- Tahap 3: dashboard KPI harian.
-- 1. Pemetaan akun (account_class, report_line, kpi_group) untuk rumus KPI.
-- 2. Fungsi dashboard yang menghitung angka dari data aktif dan menyembunyikan
--    laba bersih, biaya lain, dividen dan saldo bank dari manager (dicek di database).
-- 3. Input saldo bank manual (rekening koran) dan pencocokan dengan saldo GL, khusus owner/direksi.

-- ---------------------------------------------------------------------------
-- 1. Pemetaan akun
-- ---------------------------------------------------------------------------
-- Aturan bawaan berdasarkan kode akun ESB. Akun yang sudah dipetakan manual di coa_accounts
-- tidak ditimpa; akun baru dari upload berikutnya otomatis memakai aturan ini sampai dipetakan.

create or replace function default_account_class(p_code text) returns account_class
language sql immutable as $$
  select case
    when p_code like '1 %' then 'asset'
    when p_code like '2 %' then 'liability'
    when p_code like '3 %' then 'equity'
    when p_code like '4 1 03 %' then 'contra_revenue'
    when p_code like '4 %' then 'revenue'
    when p_code like '5 %' then 'cogs'
    when p_code like '6 %' then 'opex'
    else 'other_income_expense'
  end::account_class
$$;

create or replace function default_kpi_group(p_code text) returns text
language sql immutable as $$
  select case
    when p_code = '4 1 01 01' then 'sales_food'
    when p_code = '4 1 01 02' then 'sales_beverage'
    when p_code = '4 1 01 03' then 'service_charge'   -- "Sales - Other" = service charge
    when p_code like '4 1 03 %' then 'discount'
    when p_code like '4 %' then 'sales_other'
    when p_code = '5 1 01 01' then 'cogs_food'
    when p_code = '5 1 01 02' then 'cogs_beverage'
    when p_code = '5 1 03 03' then 'cogs_waste'
    when p_code like '5 %' then 'cogs_other'
    when p_code like '6 1 02 %' then 'labor'          -- Salary, Service Charge Incentives, dst.
    when p_code in ('6 1 01 02', '6 1 01 04') then 'payment_fee'
    when p_code like '6 %' then 'opex_other'
    when p_code like '1 1 02 %' then 'bank'
    when p_code like '3 1 03 %' then 'dividend'
    else null
  end
$$;

create or replace function default_report_line(p_code text) returns text
language sql immutable as $$
  select case
    when p_code like '4 1 03 %' then 'Discount'
    when p_code like '4 %' then 'Sales'
    when p_code like '5 %' then 'COGS'
    when p_code like '6 %' then 'Operational Expense'
    when p_code like '7 %' then 'Other Income/Expense'
    when p_code like '1 %' or p_code like '2 %' or p_code like '3 %' then 'Balance Sheet'
    else 'Other Income/Expense'
  end
$$;

update coa_accounts set
  account_class = coalesce(account_class, default_account_class(code)),
  kpi_group = coalesce(kpi_group, default_kpi_group(code)),
  report_line = coalesce(report_line, default_report_line(code)),
  normal_balance = coalesce(normal_balance,
    case when default_account_class(code) in ('asset', 'contra_revenue', 'cogs', 'opex', 'other_income_expense')
         then 'debit' else 'credit' end),
  -- Ekuitas (termasuk dividen) dan rekening bank hanya untuk owner/direksi.
  is_restricted = is_restricted or code like '3 %' or code like '1 1 02 %';

-- Akun baru yang masuk lewat upload langsung mendapat pemetaan bawaan.
create or replace function _coa_defaults() returns trigger
language plpgsql as $$
begin
  new.account_class := coalesce(new.account_class, default_account_class(new.code));
  new.kpi_group := coalesce(new.kpi_group, default_kpi_group(new.code));
  new.report_line := coalesce(new.report_line, default_report_line(new.code));
  new.normal_balance := coalesce(new.normal_balance,
    case when new.account_class in ('asset', 'contra_revenue', 'cogs', 'opex', 'other_income_expense')
         then 'debit' else 'credit' end);
  new.is_restricted := new.is_restricted or new.code like '3 %' or new.code like '1 1 02 %';
  return new;
end;
$$;

create trigger coa_defaults before insert on coa_accounts
  for each row execute function _coa_defaults();

-- ---------------------------------------------------------------------------
-- 2. Fungsi dashboard
-- ---------------------------------------------------------------------------
-- Fungsi berjalan sebagai pemilik database (security definer) agar bisa membaca GL,
-- lalu memeriksa sendiri siapa yang memanggil: outlet harus boleh dilihat, dan untuk
-- manager kolom laba bersih / biaya lain dikosongkan.

create or replace function _require_outlet(p_outlet uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if current_app_role() is null or not can_see_outlet(p_outlet) then
    raise exception 'Tidak punya akses ke outlet ini.' using errcode = '42501';
  end if;
end;
$$;

-- Angka harian: POS (penjualan, bill, pax) + GL (penjualan P&L, HPP, tenaga kerja, laba).
-- Semua angka GL memakai tanda "positif = sesuai nama": penjualan positif, biaya positif.
create or replace function dashboard_daily(p_outlet uuid, p_from date, p_to date)
returns table (
  day date,
  pos_sales_total numeric, pos_discount numeric, pos_net_sales numeric, pos_service_charge numeric,
  pos_bills integer, pos_pax integer,
  gl_posted boolean,           -- true jika jurnal penjualan POS hari itu sudah ada di GL
  gl_net_sales numeric,        -- food + beverage + service charge - diskon
  gl_cogs numeric,
  gl_labor numeric,            -- gaji dan insentif, apa adanya sesuai tanggal jurnal di ESB
  gl_opex_other numeric,       -- null untuk manager
  gl_other numeric,            -- pendapatan/beban lain (beban positif); null untuk manager
  gl_net_profit numeric        -- null untuk manager
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_mgmt boolean := is_management();
  v_company uuid;
begin
  perform _require_outlet(p_outlet);
  select company_id into v_company from outlets where id = p_outlet;

  return query
  with days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  ),
  gl as (
    select e.journal_date as day,
           coalesce(c.account_class, default_account_class(e.account_code)) as cls,
           coalesce(c.kpi_group, default_kpi_group(e.account_code)) as grp,
           e.debit - e.credit as dr
    from gl_entries_active e
    left join coa_accounts c on c.company_id = v_company and c.code = e.account_code
    where e.outlet_id = p_outlet and e.journal_date between p_from and p_to
  ),
  gl_day as (
    select g.day,
           bool_or(g.cls = 'revenue') as posted,
           sum(case when g.cls in ('revenue', 'contra_revenue') then -g.dr else 0 end) as net_sales,
           sum(case when g.cls = 'cogs' then g.dr else 0 end) as cogs,
           sum(case when g.cls = 'opex' and g.grp = 'labor' then g.dr else 0 end) as labor,
           sum(case when g.cls in ('opex', 'depreciation') and g.grp is distinct from 'labor' then g.dr else 0 end) as opex_other,
           sum(case when g.cls in ('other_income_expense', 'tax') then g.dr else 0 end) as other
    from gl g group by g.day
  ),
  pos as (
    select s.sales_date as day, sum(s.sales_total) as sales_total, sum(s.discount_total) as discount,
           sum(s.net_sales) as net_sales, sum(s.service_charge) as service_charge,
           sum(s.bills)::int as bills, sum(s.pax)::int as pax
    from pos_daily_sales_active s
    where s.outlet_id = p_outlet and s.sales_date between p_from and p_to
    group by s.sales_date
  )
  select d.day,
         p.sales_total, p.discount, p.net_sales, p.service_charge, p.bills, p.pax,
         coalesce(g.posted, false),
         coalesce(g.net_sales, 0), coalesce(g.cogs, 0), coalesce(g.labor, 0),
         case when v_mgmt then coalesce(g.opex_other, 0) end,
         case when v_mgmt then coalesce(g.other, 0) end,
         case when v_mgmt then coalesce(g.net_sales, 0) - coalesce(g.cogs, 0) - coalesce(g.labor, 0)
                               - coalesce(g.opex_other, 0) - coalesce(g.other, 0) end
  from days d
  left join gl_day g on g.day = d.day
  left join pos p on p.day = d.day
  order by d.day;
end;
$$;

-- Laba rugi per akun untuk satu rentang tanggal, ditambah dividen (di bawah garis laba).
-- Hanya owner/direksi.
create or replace function dashboard_pnl(p_outlet uuid, p_from date, p_to date)
returns table (
  account_code text, account_name text, account_class account_class, kpi_group text,
  report_line text,
  amount numeric               -- penjualan positif; diskon, biaya dan dividen juga positif
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_company uuid;
begin
  perform _require_outlet(p_outlet);
  if not is_management() then
    raise exception 'Laporan laba rugi hanya untuk owner dan direksi.' using errcode = '42501';
  end if;
  select company_id into v_company from outlets where id = p_outlet;

  return query
  with t as (
    select e.account_code as code,
           coalesce(c.name, e.account_code) as name,
           coalesce(c.account_class, default_account_class(e.account_code)) as cls,
           coalesce(c.kpi_group, default_kpi_group(e.account_code)) as grp,
           coalesce(c.report_line, default_report_line(e.account_code)) as line,
           e.debit, e.credit
    from gl_entries_active e
    left join coa_accounts c on c.company_id = v_company and c.code = e.account_code
    where e.outlet_id = p_outlet and e.journal_date between p_from and p_to
  )
  select t.code, max(t.name), t.cls, max(t.grp), max(t.line),
         sum(case when t.cls = 'revenue' then t.credit - t.debit else t.debit - t.credit end)
  from t
  where t.cls not in ('asset', 'liability', 'equity') or t.grp = 'dividend'
  group by t.code, t.cls
  order by replace(t.code, ' ', '');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Saldo bank: input manual dari rekening koran, dibandingkan dengan saldo GL
-- ---------------------------------------------------------------------------

create table bank_balance_snapshots (
  id bigint generated always as identity primary key,
  outlet_id uuid not null references outlets (id),
  account_code text not null,              -- akun bank di GL, misalnya '1 1 02 01'
  as_of_date date not null,
  statement_balance numeric(18,4) not null,
  note text,
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (outlet_id, account_code, as_of_date)
);

alter table bank_balance_snapshots enable row level security;
create policy manage_bank_snapshots on bank_balance_snapshots for all
  using (is_management()) with check (is_management());

grant all on bank_balance_snapshots to service_role;
grant select, insert, update, delete on bank_balance_snapshots to authenticated;
grant usage, select on sequence bank_balance_snapshots_id_seq to service_role, authenticated;

-- Saldo GL satu akun pada akhir satu tanggal: saldo awal bulan (dari batch aktif bulan itu)
-- + mutasi sampai tanggal tersebut. Null jika GL bulan itu belum diunggah.
create or replace function _gl_balance_at(p_outlet uuid, p_code text, p_date date) returns numeric
language sql stable security definer set search_path = public as $$
  select case when b.id is null then null else
    coalesce((select o.balance from gl_opening_balances o
              where o.import_batch_id = b.id and o.account_code = p_code), 0)
    + coalesce((select sum(e.debit - e.credit) from gl_entries e
                where e.import_batch_id = b.id and e.account_code = p_code
                  and e.journal_date <= p_date), 0)
  end
  from (select 1) one
  left join import_batches b
    on b.report_type = 'gl' and b.outlet_id = p_outlet and b.status = 'active'
   and b.period_start = date_trunc('month', p_date)::date
$$;

create or replace function bank_reconciliation(p_outlet uuid)
returns table (
  id bigint, account_code text, account_name text, as_of_date date,
  statement_balance numeric, gl_balance numeric, difference numeric,
  gl_last_journal date,        -- tanggal jurnal terakhir di GL bulan itu (untuk akun mana pun)
  note text, created_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_outlet(p_outlet);
  if not is_management() then
    raise exception 'Saldo bank hanya untuk owner dan direksi.' using errcode = '42501';
  end if;

  return query
  select s.id, s.account_code, coalesce(c.name, s.account_code), s.as_of_date, s.statement_balance,
         g.bal, s.statement_balance - g.bal,
         (select max(e.journal_date) from gl_entries_active e
          where e.outlet_id = p_outlet
            and date_trunc('month', e.journal_date) = date_trunc('month', s.as_of_date)),
         s.note, s.created_at
  from bank_balance_snapshots s
  join outlets o on o.id = s.outlet_id
  left join coa_accounts c on c.company_id = o.company_id and c.code = s.account_code
  cross join lateral (select _gl_balance_at(p_outlet, s.account_code, s.as_of_date) as bal) g
  where s.outlet_id = p_outlet
  order by s.as_of_date desc, s.account_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Hak akses fungsi
-- ---------------------------------------------------------------------------

revoke all on function _require_outlet(uuid) from public, anon;
revoke all on function _gl_balance_at(uuid, text, date) from public, anon, authenticated;
revoke all on function dashboard_daily(uuid, date, date) from public, anon;
revoke all on function dashboard_pnl(uuid, date, date) from public, anon;
revoke all on function bank_reconciliation(uuid) from public, anon;

grant execute on function _require_outlet(uuid) to authenticated, service_role;
grant execute on function _gl_balance_at(uuid, text, date) to service_role;
grant execute on function dashboard_daily(uuid, date, date) to authenticated, service_role;
grant execute on function dashboard_pnl(uuid, date, date) to authenticated, service_role;
grant execute on function bank_reconciliation(uuid) to authenticated, service_role;
