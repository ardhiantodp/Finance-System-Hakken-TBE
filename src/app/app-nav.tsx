import Link from "next/link";
import type { CurrentUser } from "@/lib/auth";
import { signOut } from "./login/actions";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", direksi: "Direksi", manager: "Manager" };

/** Top navigation shared by the signed-in pages. Links only show what the role may open. */
export function AppNav({ user, active }: { user: CurrentUser; active: "dashboard" | "bank" | "upload" }) {
  const management = user.role === "owner" || user.role === "direksi";
  const links = [
    { key: "dashboard", href: "/dashboard", label: "Dashboard", show: true },
    { key: "bank", href: "/bank", label: "Saldo bank", show: management },
    { key: "upload", href: "/upload", label: "Upload", show: management },
  ].filter((l) => l.show);

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3 dark:border-neutral-800">
      <nav className="flex flex-wrap items-center gap-4 text-sm">
        <span className="font-semibold">Sistem Keuangan TBE</span>
        {links.map((l) => (
          <Link
            key={l.key}
            href={l.href}
            className={l.key === active ? "font-medium underline underline-offset-4" : "text-neutral-500 hover:underline"}
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <form action={signOut} className="text-sm text-neutral-500">
        {user.email} ({user.role ? ROLE_LABEL[user.role] : "tanpa role"}) · <button className="underline">Keluar</button>
      </form>
    </header>
  );
}
