"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ClipboardList,
  LayoutDashboard,
  Menu,
  Search,
  ShoppingCart,
  Users,
} from "lucide-react";
import { Sidebar } from "./sidebar";
import { InstallButton } from "./pwa";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";

const TABS = [
  { href: "/caixa", label: "Caixa", icon: ShoppingCart },
  { href: "/os", label: "OS", icon: ClipboardList },
  { href: "/", label: "Início", icon: LayoutDashboard },
  { href: "/clientes", label: "Clientes", icon: Users },
];

export function AppShell({
  user,
  children,
}: {
  user: { name: string; role: string };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const path = usePathname();
  const router = useRouter();
  const pos = path.startsWith("/caixa");

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="flex h-dvh overflow-hidden">
      {open && (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[min(280px,88vw)] transform transition-transform duration-200 lg:static lg:z-auto lg:w-[260px] lg:shrink-0 lg:translate-x-0",
          pos && "lg:hidden",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <Sidebar user={user} onClose={() => setOpen(false)} />
      </div>

      <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper/95 px-3 py-2 backdrop-blur sm:gap-3 sm:px-6 sm:py-0 sm:h-16 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-ink",
              !pos && "lg:hidden"
            )}
            onClick={() => setOpen(true)}
            aria-label="Abrir menu"
          >
            <Menu size={18} />
          </button>
          <form
            className="relative min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!q.trim()) return;
              router.push(`/os?q=${encodeURIComponent(q.trim())}`);
            }}
          >
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="OS, cliente, IMEI…"
              className="h-10 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-sm outline-none ring-brass/30 focus:ring-2"
            />
          </form>
          <div className="hidden shrink-0 items-center gap-2 text-xs text-muted lg:flex">
            <span className="rounded-full bg-ok/10 px-2.5 py-1 font-semibold text-ok">Oficina aberta</span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 lg:pb-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
          {children}
        </main>

        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-sidebar/95 px-1 pt-1 backdrop-blur pb-[max(0.4rem,env(safe-area-inset-bottom))] lg:hidden">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.href === "/" ? path === "/" : path.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold",
                  active ? "text-brass" : "text-muted"
                )}
              >
                <Icon size={18} />
                {tab.label}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold text-muted"
          >
            <Menu size={18} />
            Menu
          </button>
        </nav>
      </div>
    </div>
  );
}

export function InstallHint() {
  return (
    <div className="mb-4 lg:hidden">
      <InstallButton />
    </div>
  );
}
