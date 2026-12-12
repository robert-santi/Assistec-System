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
  companyName,
  children,
}: {
  user: { name: string; role: string };
  companyName: string;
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
          className={cn(
            "fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px]",
            !pos && "lg:hidden"
          )}
          onClick={() => setOpen(false)}
        />
      )}

      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[min(280px,88vw)] transform transition-transform duration-200",
          pos
            ? "shadow-[24px_0_60px_rgba(0,0,0,0.55)] lg:w-[280px]"
            : "lg:static lg:z-auto lg:w-[260px] lg:shrink-0 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <Sidebar
          user={user}
          companyName={companyName}
          showClose={pos}
          onClose={() => setOpen(false)}
        />
      </div>

      <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-line/80 bg-paper/80 px-3 py-2 backdrop-blur-xl sm:gap-3 sm:px-6 sm:py-0 sm:h-16 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-card/70 text-ink transition hover:border-brass/40 hover:bg-paper-2 active:scale-95",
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
              className="h-10 w-full rounded-xl border border-line bg-card/70 pl-9 pr-3 text-sm shadow-[inset_0_1px_2px_rgba(0,0,0,0.3)] outline-none transition placeholder:text-muted/60 hover:border-brass/35 focus:border-brass/60 focus:ring-4 focus:ring-brass/15"
            />
          </form>
          <div className="hidden shrink-0 items-center gap-2 text-xs text-muted lg:flex">
            <span className="flex items-center gap-1.5 rounded-full bg-ok/10 px-2.5 py-1 font-semibold text-ok ring-1 ring-inset ring-ok/25">
              <span className="h-1.5 w-1.5 rounded-full bg-ok shadow-[0_0_8px_rgba(61,220,151,0.7)]" />
              Oficina aberta
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 lg:pb-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
          {children}
        </main>

        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line/80 bg-sidebar/92 px-1 pt-1 backdrop-blur-xl pb-[max(0.4rem,env(safe-area-inset-bottom))] lg:hidden">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.href === "/" ? path === "/" : path.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold transition",
                  active ? "bg-brass/12 text-brass" : "text-muted active:bg-[var(--hover)]"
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
            className="flex flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold text-muted active:bg-[var(--hover)]"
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
