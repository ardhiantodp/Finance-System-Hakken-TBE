import Link from "next/link";
import type { CurrentUser } from "@/lib/auth";
import { Icon, type IconName } from "./icons";
import { signOut } from "./login/actions";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", direksi: "Direksi", manager: "Manager" };

/** Top bar shared by the signed-in pages. Links only show what the role may open. */
export function AppNav({ user, active }: { user: CurrentUser; active: "dashboard" | "bank" | "upload" }) {
  const management = user.role === "owner" || user.role === "direksi";
  const links: { key: string; href: string; label: string; icon: IconName; show: boolean }[] = [
    { key: "dashboard", href: "/dashboard", label: "Dashboard", icon: "chart", show: true },
    { key: "bank", href: "/bank", label: "Saldo bank", icon: "bank", show: management },
    { key: "upload", href: "/upload", label: "Upload", icon: "upload", show: management },
  ];
  const initial = (user.email ?? "?").slice(0, 1).toUpperCase();

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-5">
          <Link href="/dashboard" className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-xs font-bold tracking-tight text-brand-ink">TBE</span>
            <span className="hidden text-sm leading-tight font-semibold sm:block">
              Sistem Keuangan
              <span className="block text-xs font-normal text-muted">PT Triniti Beverage Eterna</span>
            </span>
          </Link>
          <nav className="flex items-center gap-1">
            {links
              .filter((l) => l.show)
              .map((l) => (
                <Link
                  key={l.key}
                  href={l.href}
                  aria-current={l.key === active ? "page" : undefined}
                  title={l.label}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap transition ${
                    l.key === active ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-surface-2 hover:text-foreground"
                  }`}
                >
                  <Icon name={l.icon} />
                  <span className="hidden sm:inline">{l.label}</span>
                </Link>
              ))}
          </nav>
        </div>
        <form action={signOut} className="flex items-center gap-2 text-sm">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-xs font-semibold ring-1 ring-line">{initial}</span>
          <span className="hidden leading-tight md:block">
            <span className="block max-w-[180px] truncate text-xs">{user.email}</span>
            <span className="block text-xs text-muted">{user.role ? ROLE_LABEL[user.role] : "Tanpa role"}</span>
          </span>
          <button className="ml-1 rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-foreground" title="Keluar" aria-label="Keluar">
            <Icon name="logout" />
          </button>
        </form>
      </div>
    </header>
  );
}

/** Page wrapper: top bar + centered content. */
export function AppShell({ user, active, children }: { user: CurrentUser; active: "dashboard" | "bank" | "upload"; children: React.ReactNode }) {
  return (
    <>
      <AppNav user={user} active={active} />
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-16">{children}</main>
    </>
  );
}
