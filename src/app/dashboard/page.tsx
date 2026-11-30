import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { posSales, ratio, unusualDays, type DailyRow } from "@/lib/dashboard/kpi";
import { loadDashboard, type DashboardData } from "@/lib/dashboard/load";
import { pnlLines } from "@/lib/dashboard/pnl";
import { count, dayMonth, monthName, pct, rupiah, rupiahShort, signedPct, weekday } from "@/lib/format";
import { AppShell } from "../app-nav";
import { Icon, type IconName } from "../icons";
import { DailySalesChart } from "./daily-chart";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: "Belum final", cls: "badge-warn" },
  closing: { label: "Sedang ditutup", cls: "badge-muted" },
  final: { label: "Final", cls: "badge-ok" },
};

/** HPP % of a single day above this is highlighted in the daily table. */
const HIGH_COGS = 0.4;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ outlet?: string; bulan?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const params = await searchParams;

  if (!user.role) {
    return (
      <AppShell user={user} active="dashboard">
        <div className="card card-pad text-muted">
          {user.configError ?? `Akun ${user.email} belum punya role. Minta owner untuk memberi akses.`}
        </div>
      </AppShell>
    );
  }

  const result = await loadDashboard(user, params);
  return (
    <AppShell user={user} active="dashboard">
      {result.ok ? <Dashboard d={result.data} /> : <div className="card card-pad text-bad">{result.message}</div>}
    </AppShell>
  );
}

function Dashboard({ d }: { d: DashboardData }) {
  const unusual = unusualDays(d.days);
  const outletName = d.outlets.find((o) => o.id === d.outletId)?.name;
  const q = (bulan: string, outlet = d.outletId) => `/dashboard?outlet=${outlet}&bulan=${bulan}`;
  const status = STATUS[d.periodStatus] ?? STATUS.open;
  const prevMonth = d.kpi.sales.prevPeriod.from.slice(0, 7);
  const prevByDay = new Map(d.previousDays.map((r) => [r.day.slice(8, 10), r]));

  return (
    <div className="space-y-6">
      {/* Page header */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-brand">{outletName}</p>
          <h1 className="mt-0.5 text-3xl font-semibold tracking-tight">{monthName(d.month)}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className={status.cls}>{status.label}</span>
            <span className="badge-muted">
              <Icon name="calendar" className="h-3 w-3" /> POS s.d. {dayMonth(d.kpi.posThrough)}
            </span>
            <span className="badge-muted">
              <Icon name="calendar" className="h-3 w-3" /> GL s.d. {dayMonth(d.kpi.glThrough)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.outlets.length > 1 && (
            <nav className="segmented" aria-label="Outlet">
              {d.outlets.map((o) => (
                <Link key={o.id} href={q(d.month, o.id)} aria-current={o.id === d.outletId ? "page" : undefined}>
                  {o.name}
                </Link>
              ))}
            </nav>
          )}
          <nav className="segmented" aria-label="Bulan">
            {d.months.map((m) => (
              <Link key={m} href={q(m)} aria-current={m === d.month ? "page" : undefined}>
                {monthName(m)}
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <Highlights d={d} />
      <KpiCards d={d} />

      {/* Chart */}
      <section className="card card-pad">
        <ChartHeader d={d} />
        <div className="-mx-5 mt-4 overflow-x-auto px-5">
          <div className="min-w-[620px]">
          <DailySalesChart
            monthName={monthName(d.month)}
            prevMonthName={monthName(prevMonth)}
            days={d.days.map((r) => {
              const p = prevByDay.get(r.day.slice(8, 10));
              return {
                day: r.day,
                label: `${weekday(r.day)}, ${dayMonth(r.day)}`,
                sales: posSales(r),
                bills: r.pos_bills,
                unusual: unusual.has(r.day),
                prevLabel: p ? `${weekday(p.day)}, ${dayMonth(p.day)}` : null,
                prevSales: p ? posSales(p) : null,
              };
            })}
          />
          </div>
        </div>
      </section>

      <DailyTable d={d} unusual={unusual} />
      {d.pnl && <PnlTable d={d} />}
    </div>
  );
}

/* ------------------------------------------------------------------------- */

function Delta({ value, text, goodWhenUp = true }: { value: number | null; text: string | null; goodWhenUp?: boolean }) {
  if (value === null || text === null) return null;
  const flat = Math.abs(value) < 0.0005;
  const good = flat ? null : value > 0 === goodWhenUp;
  const cls = good === null ? "badge-muted" : good ? "badge-ok" : "badge-bad";
  return (
    <span className={cls}>
      {!flat && <Icon name={value > 0 ? "up" : "down"} className="h-3 w-3" />}
      {text}
    </span>
  );
}

function Highlights({ d }: { d: DashboardData }) {
  const { kpi } = d;
  const prevName = monthName(kpi.sales.prevPeriod.from.slice(0, 7));
  const range = `${dayMonth(kpi.sales.prevPeriod.from)}–${dayMonth(kpi.sales.prevPeriod.to)}`;

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Hero: sales */}
      <div className="card relative overflow-hidden p-6 lg:col-span-2">
        <div className="pointer-events-none absolute -top-16 -right-16 h-56 w-56 rounded-full bg-brand-soft opacity-60 dark:opacity-30" />
        <div className="relative">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
              <Icon name="sales" />
            </span>
            Penjualan s.d. {dayMonth(kpi.posThrough)}
          </div>
          <div className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{rupiahShort(kpi.sales.value)}</div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <Delta value={kpi.sales.growth} text={signedPct(kpi.sales.growth)} />
            <span className="text-muted">
              vs {range} ({rupiahShort(kpi.sales.previous)})
            </span>
          </div>
          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-line pt-4">
            <MiniStat label="Bill" value={count(kpi.bills.value)} delta={<Delta value={kpi.bills.growth} text={signedPct(kpi.bills.growth)} />} />
            <MiniStat label="Pax" value={count(kpi.pax)} />
            <MiniStat label="Rata-rata / bill" value={rupiahShort(kpi.avgPerBill)} />
          </dl>
        </div>
      </div>

      {/* Second highlight: profit for management, gross margin for managers */}
      {kpi.profit ? (
        <div className="card flex flex-col p-6">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
              <Icon name="wallet" />
            </span>
            Laba bersih s.d. {dayMonth(kpi.glThrough)}
          </div>
          <div className="mt-3 text-4xl font-semibold tracking-tight">{rupiahShort(kpi.profit.value)}</div>
          <div className="mt-2 text-sm">
            Margin <span className="font-semibold">{pct(kpi.profit.marginPct)}</span>
          </div>
          {!kpi.labor.booked && (
            <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
              Gaji bulan ini belum dibukukan, jadi laba masih terlihat lebih tinggi.
            </p>
          )}
          <p className="mt-auto pt-4 text-xs text-muted">
            {prevName} penuh: {rupiahShort(kpi.profit.previousFullValue)} · margin {pct(kpi.profit.previousFullMarginPct)}
          </p>
        </div>
      ) : (
        <div className="card flex flex-col p-6">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
              <Icon name="margin" />
            </span>
            Margin kotor
          </div>
          <div className="mt-3 text-4xl font-semibold tracking-tight">{pct(kpi.grossMarginPct)}</div>
          <p className="mt-auto pt-4 text-xs text-muted">Penjualan bersih dikurangi HPP, dibagi penjualan bersih.</p>
        </div>
      )}
    </section>
  );
}

function MiniStat({ label, value, delta }: { label: string; value: string; delta?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-center gap-2 text-lg font-semibold">
        {value}
        {delta}
      </dd>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  delta,
  note,
  meter,
}: {
  icon: IconName;
  label: string;
  value: string;
  delta?: React.ReactNode;
  note?: React.ReactNode;
  meter?: number | null;
}) {
  return (
    <div className="card flex flex-col p-5">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-surface-2 text-foreground ring-1 ring-line">
          <Icon name={icon} />
        </span>
        {label}
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-2">
        <span className="text-2xl font-semibold tracking-tight">{value}</span>
        {delta}
      </div>
      {meter !== undefined && meter !== null && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-brand-soft">
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(1, meter)) * 100}%` }} />
        </div>
      )}
      {note && <div className="mt-auto pt-3 text-xs text-muted">{note}</div>}
    </div>
  );
}

function KpiCards({ d }: { d: DashboardData }) {
  const { kpi } = d;
  const prevName = monthName(kpi.sales.prevPeriod.from.slice(0, 7));
  const cogsDiff = kpi.cogs.pct !== null && kpi.cogs.previousPct !== null ? kpi.cogs.pct - kpi.cogs.previousPct : null;
  const pointText = cogsDiff === null ? null : `${cogsDiff > 0 ? "+" : cogsDiff < 0 ? "−" : ""}${Math.abs(cogsDiff * 100).toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} poin`;

  return (
    <section className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${d.management ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      <KpiCard
        icon="box"
        label={`HPP s.d. ${dayMonth(kpi.glThrough)}`}
        value={pct(kpi.cogs.pct)}
        delta={<Delta value={cogsDiff} text={pointText} goodWhenUp={false} />}
        meter={kpi.cogs.pct}
        note={`${rupiahShort(kpi.cogs.value)} · ${prevName} periode sama ${pct(kpi.cogs.previousPct)}`}
      />
      {d.management && (
        <KpiCard
          icon="margin"
          label="Margin kotor"
          value={pct(kpi.grossMarginPct)}
          meter={kpi.grossMarginPct}
          note="Penjualan bersih − HPP"
        />
      )}
      <KpiCard
        icon="people"
        label="Biaya tenaga kerja"
        value={kpi.labor.booked ? pct(kpi.labor.pct) : "Belum dibukukan"}
        meter={kpi.labor.booked ? kpi.labor.pct : undefined}
        note={
          <>
            Sesuai tanggal jurnal gaji di ESB.
            <br />
            {prevName}: {pct(kpi.labor.previousPct)} ({rupiahShort(kpi.labor.previousValue)})
          </>
        }
      />
      <KpiCard
        icon="receipt"
        label="Penjualan bersih (GL)"
        value={rupiahShort(kpi.cogs.netSales)}
        note={`Food + beverage + service charge − diskon, s.d. ${dayMonth(kpi.glThrough)}`}
      />
    </section>
  );
}

function ChartHeader({ d }: { d: DashboardData }) {
  const withSales = d.days.filter((r) => posSales(r) !== null);
  const best = withSales.reduce<DailyRow | null>((b, r) => (b === null || (posSales(r) ?? 0) > (posSales(b) ?? 0) ? r : b), null);
  const avg = withSales.length ? withSales.reduce((a, r) => a + (posSales(r) ?? 0), 0) / withSales.length : null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="section-title">Penjualan harian</h2>
        <p className="section-sub">Penjualan bersih + service charge dari Daily Sales Summary. Arahkan kursor ke batang untuk detail.</p>
      </div>
      <div className="flex gap-6 text-sm">
        <div>
          <div className="text-xs text-muted">Rata-rata per hari</div>
          <div className="font-semibold">{rupiahShort(avg)}</div>
        </div>
        {best && (
          <div>
            <div className="flex items-center gap-1 text-xs text-muted">
              <Icon name="star" className="h-3 w-3" /> Hari terbaik
            </div>
            <div className="font-semibold">
              {weekday(best.day)}, {dayMonth(best.day)} · {rupiahShort(posSales(best))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DailyTable({ d, unusual }: { d: DashboardData; unusual: Set<string> }) {
  const rows = d.days.filter((r) => r.pos_net_sales !== null || r.gl_posted || r.gl_labor !== 0);
  const th = "px-3 text-right";
  const td = "px-3 py-2 text-right tabular-nums";
  return (
    <section className="card overflow-hidden">
      <div className="card-pad pb-3">
        <h2 className="section-title">Rincian per hari</h2>
        <p className="section-sub">
          Penjualan, bill dan pax dari Daily Sales Summary. HPP{d.management ? ", tenaga kerja dan laba" : " dan tenaga kerja"} dari General
          Ledger sesuai tanggal jurnal. HPP di atas {pct(HIGH_COGS)} ditandai merah.
        </p>
      </div>
      <div className="max-h-[560px] overflow-auto border-t border-line">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="table-head sticky top-0 z-10 bg-surface-2">
            <tr className="border-b border-line">
              <th className="px-3 text-left">Tanggal</th>
              <th className={th}>Penjualan</th>
              <th className={th}>Bill</th>
              <th className={th}>Pax</th>
              <th className={th}>Rata-rata/bill</th>
              <th className={th}>HPP</th>
              <th className={th}>HPP %</th>
              <th className={th}>Tenaga kerja</th>
              {d.management && <th className={th}>Laba bersih</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const sales = posSales(r);
              const note = d.notes[r.day];
              const wd = new Date(`${r.day}T00:00:00Z`).getUTCDay();
              const weekend = wd === 0 || wd === 6;
              const cogsPct = ratio(r.gl_cogs, r.gl_net_sales);
              return (
                <tr key={r.day} className={`border-b border-line last:border-0 hover:bg-surface-2 ${weekend ? "bg-surface-2/60" : ""}`}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className={weekend ? "font-medium" : ""}>
                      {weekday(r.day)}, {dayMonth(r.day)}
                    </span>
                    {unusual.has(r.day) && (
                      <span className="ml-1.5 badge-muted" title="Rata-rata per bill di atas 1,5× rata-rata bulan ini">
                        tidak biasa
                      </span>
                    )}
                    {note && <div className="text-xs text-muted">{note}</div>}
                  </td>
                  <td className={`${td} font-medium`}>{rupiah(sales)}</td>
                  <td className={td}>{count(r.pos_bills)}</td>
                  <td className={td}>{count(r.pos_pax)}</td>
                  <td className={td}>{rupiah(sales !== null ? ratio(sales, r.pos_bills ?? 0) : null)}</td>
                  {r.gl_posted ? (
                    <>
                      <td className={td}>{rupiah(r.gl_cogs)}</td>
                      <td className={td}>
                        <span className={cogsPct !== null && cogsPct > HIGH_COGS ? "badge-bad" : ""}>{pct(cogsPct)}</span>
                      </td>
                    </>
                  ) : (
                    <td className="px-3 py-2 text-right" colSpan={2}>
                      <span className="badge-muted">belum di GL</span>
                    </td>
                  )}
                  <td className={td}>{r.gl_labor ? rupiah(r.gl_labor) : <span className="text-muted">–</span>}</td>
                  {d.management && (
                    <td className={`${td} ${(r.gl_net_profit ?? 0) < 0 ? "text-bad" : ""}`}>{r.gl_posted ? rupiah(r.gl_net_profit) : ""}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PnlTable({ d }: { d: DashboardData }) {
  const pnl = d.pnl!;
  const cur = pnlLines(pnl.current);
  const same = pnlLines(pnl.previousSameDays);
  const full = pnlLines(pnl.previousFull);
  const find = (lines: typeof cur, key: string) => lines.find((l) => l.key === key)?.amount ?? 0;
  const prevName = monthName(d.kpi.cogs.prevPeriod.from.slice(0, 7));
  const netSales = find(cur, "net_sales");
  const th = "px-4 text-right";
  const td = "px-4 py-2.5 text-right tabular-nums";

  return (
    <section className="card overflow-hidden">
      <div className="card-pad pb-3">
        <h2 className="section-title">Laba rugi</h2>
        <p className="section-sub">Dihitung dari General Ledger · hanya terlihat oleh owner dan direksi · klik baris untuk rincian akun.</p>
      </div>
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="table-head bg-surface-2">
            <tr className="border-b border-line">
              <th className="px-4 text-left"></th>
              <th className={th}>
                {monthName(d.month)}
                <span className="block normal-case">s.d. {dayMonth(d.kpi.glThrough)}</span>
              </th>
              <th className={th}>% penjualan</th>
              <th className={th}>
                {prevName}
                <span className="block normal-case">periode sama</span>
              </th>
              <th className={th}>
                {prevName}
                <span className="block normal-case">penuh</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cur.map((line) => {
              const total = line.kind === "total";
              const sub = line.kind === "subtotal";
              const memo = line.kind === "memo";
              const rowCls = total
                ? "bg-brand-soft font-semibold text-brand"
                : sub
                  ? "bg-surface-2 font-semibold"
                  : memo
                    ? "text-muted"
                    : "";
              return (
                <tr key={line.key} className={`border-b border-line last:border-0 ${rowCls}`}>
                  <td className="px-4 py-2.5">
                    {line.accounts.length > 0 ? (
                      <details className="group">
                        <summary className="cursor-pointer list-none">
                          <span className="mr-1.5 inline-block text-muted transition group-open:rotate-90">›</span>
                          {line.label}
                        </summary>
                        <ul className="mt-1.5 space-y-0.5 pl-4 text-xs text-muted">
                          {line.accounts.map((a) => (
                            <li key={a.code} className="flex justify-between gap-4">
                              <span>
                                {a.code} · {a.name}
                              </span>
                              <span className="tabular-nums">{rupiah(a.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <span className={sub || total ? "" : "pl-4"}>{line.label}</span>
                    )}
                  </td>
                  <td className={td}>{rupiah(line.amount)}</td>
                  <td className={`${td} text-muted`}>{memo || line.key === "sales" ? "" : pct(ratio(line.amount, netSales))}</td>
                  <td className={td}>{rupiah(find(same, line.key))}</td>
                  <td className={td}>{rupiah(find(full, line.key))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!d.kpi.labor.booked && (
        <p className="border-t border-line px-5 py-3 text-xs text-warn">
          Gaji {monthName(d.month)} belum dibukukan di ESB, sehingga laba bulan berjalan belum dikurangi gaji.
        </p>
      )}
    </section>
  );
}
