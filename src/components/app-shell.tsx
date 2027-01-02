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
import { Sidebar, type SidebarCounts } from "./sidebar";
import { OpenBadge } from "./business-hours";
import { UserSwitcher } from "./user-switcher";
import type { UserOption } from "./user-picker";
import { InstallButton } from "./pwa";
import { cn } from "@/lib/utils";
import { branchProfile } from "@/lib/branch";
import { useRouter } from "next/navigation";

function tabsFor(branch: string) {
  const p = branchProfile(branch);
  return [
    { href: "/caixa", label: "Caixa", icon: ShoppingCart },
    { href: "/os", label: p.osSingular, icon: ClipboardList },
    { href: "/", label: "Início", icon: LayoutDashboard },
    { href: "/clientes", label: p.customerLabel, icon: Users },
  ];
}

export function AppShell({
  user,
  users = [],
  companyName,
  businessHours = "",
  branch = "ASSISTENCIA",
  initialMode = "GERAL",
  counts = { prontas: 0, aguardandoPeca: 0, estoqueBaixo: 0 },
  children,
}: {
  user: { id: string; name: string; role: string; roleKey: string };
  users?: UserOption[];
  companyName: string;
  businessHours?: string;
  branch?: string;
  initialMode?: "GERAL" | "SIMPLES";
  counts?: SidebarCounts;
  children: React.ReactNode;
}) {
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const [modeOverride, setMode] = useState<"GERAL" | "SIMPLES" | null>(null);
  const mode = modeOverride ?? initialMode;
  const [collapsed, setCollapsed] = useState(false);
  const simples = mode === "SIMPLES";
  const rail = simples && collapsed;

  useEffect(() => {
    try {
      // Preferência da lateral recolhida mora no localStorage.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCollapsed(localStorage.getItem("assistec-simples-recolhida") === "1");
    } catch { /* sem localStorage: expandida */ }
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((v) => {
      try {
        localStorage.setItem("assistec-simples-recolhida", v ? "0" : "1");
      } catch { /* vale só nesta sessão */ }
      return !v;
    });
  };
  const [q, setQ] = useState("");
  const path = usePathname();
  const router = useRouter();
  const pos = path.startsWith("/pdv");
  // Menu móvel fecha sozinho ao navegar (aberto só na rota atual).
  const open = openForPath === path;
  const setOpen = (v: boolean) => setOpenForPath(v ? path : null);

  useEffect(() => {
    // Correção 01/01/2027: rolando até o fim de uma tela, o programa
    // inteiro (com a lateral) subia até o meio. A rolagem é só do
    // conteúdo principal: trava o documento enquanto o shell vive e
    // contém o overscroll no <main> (sem encadear pra janela).
    document.documentElement.classList.add("app-locked");
    return () => document.documentElement.classList.remove("app-locked");
  }, []);

  return (
    <div className="fixed inset-0 flex overflow-hidden">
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
            : rail
              ? "lg:static lg:z-auto lg:w-[76px] lg:shrink-0 lg:translate-x-0"
              : "lg:static lg:z-auto lg:w-[260px] lg:shrink-0 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <Sidebar
          user={user}
          companyName={companyName}
          mode={mode}
          onModeChange={setMode}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          counts={counts}
          branch={branch}
          showClose={pos}
          onClose={() => setOpen(false)}
        />
      </div>

      <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        <header className="app-header window-drag no-print sticky top-0 z-20 flex items-center gap-2 border-b border-line/80 bg-paper/80 px-3 py-2 backdrop-blur-xl sm:gap-3 sm:pl-6 sm:py-0 sm:h-16 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            className={cn(
              "window-no-drag flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-card/70 text-ink transition hover:border-brass/40 hover:bg-paper-2 active:scale-95",
              !pos && "lg:hidden"
            )}
            onClick={() => setOpen(true)}
            aria-label="Abrir menu"
          >
            <Menu size={18} />
          </button>
          <span className="hidden shrink-0 select-none whitespace-nowrap text-[13px] font-bold tracking-[0.04em] text-ink/85 xl:block">
            Assistec System
          </span>
          <form
            className="window-no-drag relative min-w-0 flex-1"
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
              placeholder={branchProfile(branch).searchPlaceholder}
              className="h-10 w-full rounded-xl border border-line bg-card/70 pl-9 pr-3 text-sm shadow-[inset_0_1px_2px_rgba(0,0,0,0.3)] outline-none transition placeholder:text-muted/60 hover:border-brass/35 focus:border-brass/60 focus:ring-4 focus:ring-brass/15"
            />
          </form>
          <div className="window-no-drag hidden shrink-0 items-center gap-2 text-xs text-muted lg:flex">
            <OpenBadge businessHours={businessHours} />
          </div>
          <div className="window-no-drag">
            <UserSwitcher
              current={{ id: user.id, name: user.name, role: user.roleKey }}
              users={users}
            />
          </div>
        </header>

        <main
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 sm:py-7 lg:px-8 lg:pb-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))]",
            simples &&
              "bg-[radial-gradient(900px_480px_at_85%_-10%,color-mix(in_srgb,var(--brass)_16%,transparent),transparent_60%),radial-gradient(700px_420px_at_-10%_110%,color-mix(in_srgb,var(--brass-2)_12%,transparent),transparent_60%)]"
          )}
        >
          <div className="mx-auto w-full max-w-[1500px]">{children}</div>
        </main>

        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line/80 bg-sidebar/92 px-1 pt-1 backdrop-blur-xl pb-[max(0.4rem,env(safe-area-inset-bottom))] lg:hidden">
          {tabsFor(branch).map((tab) => {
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
