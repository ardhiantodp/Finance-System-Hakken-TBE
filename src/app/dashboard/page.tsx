import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { posSales, ratio, unusualDays, type DailyRow } from "@/lib/dashboard/kpi";
import { loadDashboard, type DashboardData } from "@/lib/dashboard/load";
import { pnlLines } from "@/lib/dashboard/pnl";
import { count, dayMonth, fullDate, monthName, pct, pointChange, rupiah, rupiahShort, signedPct, weekday } from "@/lib/format";
import { AppNav } from "../app-nav";
import { DailySalesChart } from "./daily-chart";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = { open: "Belum final", closing: "Sedang ditutup", final: "Final" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ outlet?: string; bulan?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const params = await searchParams;

  if (!user.role) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <AppNav user={user} active="dashboard" />
        <p className="mt-6 text-neutral-600 dark:text-neutral-300">
          {user.configError ?? `Akun ${user.email} belum punya role. Minta owner untuk memberi akses.`}
        </p>
      </main>
    );
  }

  const result = await loadDashboard(user, params);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AppNav user={user} active="dashboard" />
      {result.ok ? <Dashboard d={result.data} /> : <p className="mt-6 text-red-600">{result.message}</p>}
    </main>
  );
}

function Dashboard({ d }: { d: DashboardData }) {
  const { kpi } = d;
  const outletName = d.outlets.find((o) => o.id === d.outletId)?.name;
  const unusual = unusualDays(d.days);
  const q = (bulan: string, outlet = d.outletId) => `/dashboard?outlet=${outlet}&bulan=${bulan}`;

  return (
    <>
      <section className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{outletName} · {monthName(d.month)}</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Penjualan POS s.d. {fullDate(kpi.posThrough)} · General Ledger s.d. {fullDate(kpi.glThrough)} ·{" "}
            <span className={d.periodStatus === "final" ? "badge-ok" : "badge-muted"}>{STATUS_LABEL[d.periodStatus] ?? d.periodStatus}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {d.outlets.length > 1 &&
            d.outlets.map((o) => (
              <Link key={o.id} href={q(d.month, o.id)} className={o.id === d.outletId ? "btn-primary" : "btn-secondary"}>
                {o.name}
              </Link>
            ))}
          {d.months.map((m) => (
            <Link key={m} href={q(m)} className={m === d.month ? "btn-primary" : "btn-secondary"}>
              {monthName(m)}
            </Link>
          ))}
        </div>
      </section>

      <KpiTiles d={d} />

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Penjualan harian</h2>
        <p className="text-sm text-neutral-500">Dari Daily Sales Summary: penjualan bersih + service charge. Tanda * = rata-rata per bill di atas 1,5× rata-rata bulan ini.</p>
        <div className="mt-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
          <DailySalesChart
            days={d.days.map((r) => ({
              day: r.day,
              label: `${weekday(r.day)}, ${dayMonth(r.day)}`,
              sales: posSales(r),
              bills: r.pos_bills,
              unusual: unusual.has(r.day),
            }))}
          />
        </div>
      </section>

      <DailyTable d={d} unusual={unusual} />

      {d.pnl && <PnlTable d={d} />}
    </>
  );
}

function Tile({ label, value, sub, note }: { label: string; value: string; sub?: string | null; note?: string | null }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="text-sm text-neutral-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {sub && <div className="mt-1 text-sm">{sub}</div>}
      {note && <div className="mt-1 text-xs text-neutral-500">{note}</div>}
    </div>
  );
}

function KpiTiles({ d }: { d: DashboardData }) {
  const { kpi } = d;
  const prevName = monthName(kpi.sales.prevPeriod.from.slice(0, 7));
  const range = (from: string, to: string | null) => (to ? `${dayMonth(from)}–${dayMonth(to)}` : "–");
  const cogsChange = pointChange(kpi.cogs.pct, kpi.cogs.previousPct);

  return (
    <section className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Tile
        label={`Penjualan s.d. ${dayMonth(kpi.posThrough)}`}
        value={rupiahShort(kpi.sales.value)}
        sub={kpi.sales.growth === null ? null : `${signedPct(kpi.sales.growth)} vs ${range(kpi.sales.prevPeriod.from, kpi.sales.prevPeriod.to)}`}
        note={`${prevName} periode sama: ${rupiahShort(kpi.sales.previous)}`}
      />
      <Tile
        label="Bill dan rata-rata per bill"
        value={`${count(kpi.bills.value)} bill`}
        sub={kpi.bills.growth === null ? null : `${signedPct(kpi.bills.growth)} vs periode sama ${prevName}`}
        note={`Rata-rata ${rupiahShort(kpi.avgPerBill)} per bill · ${count(kpi.pax)} pax`}
      />
      <Tile
        label={`HPP (COGS) s.d. ${dayMonth(kpi.glThrough)}`}
        value={pct(kpi.cogs.pct)}
        sub={cogsChange ? `${cogsChange} vs ${range(kpi.cogs.prevPeriod.from, kpi.cogs.prevPeriod.to)} (${pct(kpi.cogs.previousPct)})` : null}
        note={`${rupiahShort(kpi.cogs.value)} dari penjualan ${rupiahShort(kpi.cogs.netSales)}`}
      />
      <Tile
        label="Margin kotor"
        value={pct(kpi.grossMarginPct)}
        note="Penjualan bersih dikurangi HPP, dibagi penjualan bersih"
      />
      <Tile
        label="Biaya tenaga kerja"
        value={kpi.labor.booked ? pct(kpi.labor.pct) : "Belum dibukukan"}
        sub={kpi.labor.booked ? rupiahShort(kpi.labor.value) : null}
        note={`Gaji dan insentif dihitung sesuai tanggal jurnal di ESB (biasanya akhir bulan). ${prevName}: ${pct(kpi.labor.previousPct)} (${rupiahShort(kpi.labor.previousValue)})`}
      />
      {kpi.profit && (
        <Tile
          label={`Laba bersih s.d. ${dayMonth(kpi.glThrough)}`}
          value={rupiahShort(kpi.profit.value)}
          sub={`Margin ${pct(kpi.profit.marginPct)}`}
          note={
            (kpi.labor.booked ? "" : "Gaji bulan ini belum dibukukan, jadi laba masih terlihat lebih tinggi. ") +
            `${prevName} penuh: ${rupiahShort(kpi.profit.previousFullValue)} (margin ${pct(kpi.profit.previousFullMarginPct)})`
          }
        />
      )}
    </section>
  );
}

function DailyTable({ d, unusual }: { d: DashboardData; unusual: Set<string> }) {
  const rows = d.days.filter((r: DailyRow) => r.pos_net_sales !== null || r.gl_posted || r.gl_labor !== 0);
  const th = "py-2 pr-3 text-right font-medium";
  const td = "py-1.5 pr-3 text-right tabular-nums";
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Rincian per hari</h2>
      <p className="text-sm text-neutral-500">
        Penjualan, bill dan pax dari Daily Sales Summary. HPP{d.management ? ", tenaga kerja dan laba" : " dan tenaga kerja"} dari General Ledger, sesuai tanggal jurnal.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-neutral-500">
            <tr className="border-b border-neutral-200 dark:border-neutral-800">
              <th className="py-2 pr-3 text-left font-medium">Tanggal</th>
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
              return (
                <tr key={r.day} className="border-b border-neutral-100 dark:border-neutral-900">
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {weekday(r.day)}, {dayMonth(r.day)}
                    {unusual.has(r.day) && <span title="Rata-rata per bill tidak biasa"> *</span>}
                    {note && <div className="text-xs text-neutral-500">{note}</div>}
                  </td>
                  <td className={td}>{rupiah(sales)}</td>
                  <td className={td}>{count(r.pos_bills)}</td>
                  <td className={td}>{count(r.pos_pax)}</td>
                  <td className={td}>{rupiah(sales !== null ? ratio(sales, r.pos_bills ?? 0) : null)}</td>
                  {r.gl_posted ? (
                    <>
                      <td className={td}>{rupiah(r.gl_cogs)}</td>
                      <td className={td}>{pct(ratio(r.gl_cogs, r.gl_net_sales))}</td>
                    </>
                  ) : (
                    <td className="py-1.5 pr-3 text-right text-xs text-neutral-500" colSpan={2}>belum di GL</td>
                  )}
                  <td className={td}>{r.gl_labor ? rupiah(r.gl_labor) : ""}</td>
                  {d.management && <td className={td}>{r.gl_posted ? rupiah(r.gl_net_profit) : ""}</td>}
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
  const th = "py-2 pl-3 text-right font-medium";
  const td = "py-1.5 pl-3 text-right tabular-nums";

  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Laba rugi</h2>
      <p className="text-sm text-neutral-500">
        Dihitung dari General Ledger. Hanya terlihat oleh owner dan direksi. Klik baris untuk melihat rincian akun.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-neutral-500">
            <tr className="border-b border-neutral-200 dark:border-neutral-800">
              <th className="py-2 text-left font-medium"></th>
              <th className={th}>{monthName(d.month)}<br />s.d. {dayMonth(d.kpi.glThrough)}</th>
              <th className={th}>{prevName}<br />periode sama</th>
              <th className={th}>{prevName}<br />penuh</th>
            </tr>
          </thead>
          <tbody>
            {cur.map((line) => {
              const strong = line.kind === "subtotal" || line.kind === "total";
              const cls = `${strong ? "font-semibold" : ""} ${line.kind === "total" ? "border-t-2 border-neutral-300 dark:border-neutral-700" : "border-b border-neutral-100 dark:border-neutral-900"} ${line.kind === "memo" ? "text-neutral-500" : ""}`;
              return (
                <tr key={line.key} className={cls}>
                  <td className="py-1.5 pr-3">
                    {line.accounts.length > 0 ? (
                      <details>
                        <summary className="cursor-pointer">{line.label}</summary>
                        <ul className="mt-1 space-y-0.5 pl-4 text-xs text-neutral-500">
                          {line.accounts.map((a) => (
                            <li key={a.code}>{a.code} {a.name}: {rupiah(a.amount)}</li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      line.label
                    )}
                  </td>
                  <td className={td}>{rupiah(line.amount)}</td>
                  <td className={td}>{rupiah(find(same, line.key))}</td>
                  <td className={td}>{rupiah(find(full, line.key))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!d.kpi.labor.booked && (
        <p className="mt-2 text-xs text-neutral-500">Gaji {monthName(d.month)} belum dibukukan di ESB, sehingga laba bulan berjalan belum dikurangi gaji.</p>
      )}
    </section>
  );
}
