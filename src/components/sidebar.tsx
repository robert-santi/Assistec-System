"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, useTransition } from "react";
import {
  BarChart3,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageCircle,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Truck,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { Logo } from "./logo";
import { NAV_GROUPS, type NavGroup } from "@/lib/constants";
import { canAccessArea, canSeeFinance } from "@/lib/permissions";
import { branchProfile } from "@/lib/branch";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/lib/actions/auth";
import { setUiMode } from "@/lib/actions/ui-mode";
import { InstallButton } from "./pwa";

const ICONS = {
  LayoutDashboard,
  ClipboardList,
  MessageCircle,
  Users,
  Smartphone,
  Package,
  ShoppingCart,
  FileSpreadsheet,
  FileText,
  ReceiptText,
  Wallet,
  Wrench,
  Truck,
  ListChecks,
  BarChart3,
  Settings,
};

export type SidebarCounts = {
  prontas: number;
  aguardandoPeca: number;
  estoqueBaixo: number;
};

function badgeLabel(key: keyof SidebarCounts, branch: string): string {
  const p = branchProfile(branch);
  if (key === "estoqueBaixo") return "produtos em estoque baixo";
  if (key === "aguardandoPeca") return `${p.osLabel} — ${p.statusLabels.AGUARDANDO_PECA.toLowerCase()}`;
  return p.readyLabel.toLowerCase();
}

// No Simples os módulos avançados somem do caminho (continuam no Geral):
// nada de relatório/financeiro/fornecedor na lateral enxuta.
const SIMPLES_HIDDEN = ["/relatorios", "/financeiro", "/fornecedores"];

function groupForPath(path: string): string | null {
  if (path === "/") return "inicio";
  const match = NAV_GROUPS.filter(
    (g) => g.href !== "/" && (path === g.href || path.startsWith(`${g.href}/`))
  ).sort((a, b) => b.href.length - a.href.length)[0];
  if (match) return match.id;
  if (path.startsWith("/follow-up")) return "os";
  if (path.startsWith("/equipamentos")) return "clientes";
  if (path.startsWith("/catalogo")) return "orcamentos";
  if (path.startsWith("/fornecedores")) return "estoque";
  if (path.startsWith("/financeiro") || path.startsWith("/pdv")) return "caixa";
  if (path.startsWith("/equipe") || path.startsWith("/relatorios")) return "gestao";
  return null;
}

function SidebarInner({
  user,
  companyName,
  mode,
  onModeChange,
  collapsed,
  onToggleCollapsed,
  counts,
  branch = "ASSISTENCIA",
  showClose = false,
  onClose,
}: {
  user: { id: string; name: string; role: string; roleKey: string };
  companyName: string;
  mode: "GERAL" | "SIMPLES";
  onModeChange: (mode: "GERAL" | "SIMPLES") => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  counts: SidebarCounts;
  branch?: string;
  showClose?: boolean;
  onClose?: () => void;
}) {
  const path = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const simples = mode === "SIMPLES";
  const rail = simples && collapsed;
  // Grupo aberto: por padrão o da rota atual; a setinha guarda uma
  // escolha manual válida só para esta rota (navegar volta ao padrão).
  const [override, setOverride] = useState<{ path: string; group: string | null } | null>(null);
  const openGroup = override?.path === path ? override.group : groupForPath(path);
  const setOpenGroup = (group: string | null) => setOverride({ path, group });
  const [, startTransition] = useTransition();

  const initial = user.name.trim().charAt(0).toUpperCase() || "?";
  const finance = canSeeFinance(user.roleKey);

  const profile = branchProfile(branch);
  const groups = NAV_GROUPS.filter((g) => {
    if (profile.hiddenNav.includes(g.href)) return false;
    if (!canAccessArea(user.roleKey, g.href)) return false;
    if (simples && !g.simples) return false;
    return true;
  });

  const childrenOf = (g: NavGroup) =>
    (g.children || []).filter((c) => {
      if (profile.hiddenNav.includes(c.href.split("?")[0])) return false;
      if (c.financeOnly && !finance) return false;
      const base = c.href.split("?")[0];
      if (!canAccessArea(user.roleKey, base)) return false;
      if (simples && SIMPLES_HIDDEN.includes(base)) return false;
      return true;
    });

  const childHref = (href: string) =>
    simples && href === "/os/nova" ? "/os/nova?simples=1" : href;

  const childActive = (href: string) => {
    const [base, query] = href.split("?");
    if (base === "/os/nova") return path === "/os/nova";
    if (path !== base) {
      // Subitem de seção/aba só acende na própria tela.
      return false;
    }
    if (!query) {
      // "Todas/Produtos/Vender" não acendem junto de um filtro/aba.
      return !search.toString();
    }
    return query
      .split("&")
      .every((pair) => {
        const [k, v] = pair.split("=");
        return search.get(k) === v;
      });
  };

  const switchMode = (next: "GERAL" | "SIMPLES") => {
    if (next === mode) return;
    onModeChange(next);
    startTransition(async () => {
      try {
        await setUiMode(next);
        router.refresh();
      } catch {
        onModeChange(mode);
      }
    });
  };

  const badge = (key?: keyof SidebarCounts) =>
    key && counts[key] > 0 ? (
      <span
        title={`${counts[key]} ${badgeLabel(key, branch)}`}
        aria-label={`${counts[key]} ${badgeLabel(key, branch)}`}
        className={cn(
          "ml-auto inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold",
          key === "estoqueBaixo"
            ? "bg-rose-500/20 text-rose-300"
            : key === "aguardandoPeca"
              ? "bg-amber-500/20 text-amber-300"
              : "bg-emerald-500/20 text-emerald-300"
        )}
      >
        {counts[key]}
      </span>
    ) : null;

  return (
    <aside
      className={cn(
        "no-print flex h-full min-h-0 w-full flex-col border-r text-ink transition-[width] duration-200",
        simples
          ? "border-white/10 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--side-1)_82%,transparent),color-mix(in_srgb,var(--sidebar)_88%,transparent)_45%,color-mix(in_srgb,var(--side-2)_85%,transparent))] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl"
          : "border-line/80 bg-[linear-gradient(to_bottom,var(--side-1),var(--sidebar)_45%,var(--side-2))]"
      )}
    >
      <div
        className={cn(
          "window-drag flex items-start justify-between gap-2 pt-5",
          rail ? "flex-col items-center px-2" : "px-4 sm:px-5"
        )}
      >
        {!rail && <Logo />}
        <div className="window-no-drag flex shrink-0 items-center gap-1">
          {simples && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? "Expandir menu" : "Recolher menu para ícones"}
              title={collapsed ? "Expandir menu" : "Recolher menu"}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-[var(--hover)] hover:text-ink lg:flex"
            >
              {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
            </button>
          )}
          <button
            type="button"
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-[var(--hover)] hover:text-ink",
              !showClose && "lg:hidden"
            )}
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>
      </div>
      {!rail && (
        <>
          <p className="truncate px-5 pb-1 pt-3 text-[13px] font-semibold text-ink/90">
            {companyName}
          </p>
          {/* Botão Geral | Simples fixo na lateral; preferência por usuário. */}
          <div
            className="mx-3 mb-2 mt-1 grid grid-cols-2 gap-1 rounded-2xl border border-line/70 bg-black/25 p-1"
            role="group"
            aria-label="Modo do sistema"
          >
            {(["GERAL", "SIMPLES"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                aria-pressed={mode === m}
                className={cn(
                  "flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold transition duration-150",
                  mode === m
                    ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_6px_18px_var(--glow)]"
                    : "text-muted hover:bg-[var(--hover)] hover:text-ink"
                )}
              >
                {m === "SIMPLES" && <Sparkles size={14} />}
                {m === "GERAL" ? "Geral" : "Simples"}
              </button>
            ))}
          </div>
          <p className="px-5 pb-2 pt-1 text-[10px] font-bold uppercase tracking-[0.2em] text-muted/80">
            {simples ? "Dia a dia" : "Menu"}
          </p>
        </>
      )}
      {rail && (
        <div className="mt-3 flex flex-col items-center gap-1 px-2" role="group" aria-label="Modo do sistema">
          {(["GERAL", "SIMPLES"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              aria-pressed={mode === m}
              title={m === "GERAL" ? "Sistema Geral" : "Sistema Simples"}
              className={cn(
                "flex h-9 w-11 items-center justify-center rounded-xl text-[11px] font-bold transition",
                mode === m
                  ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white"
                  : "text-muted hover:bg-[var(--hover)] hover:text-ink"
              )}
            >
              {m === "GERAL" ? "Geral" : "Simp."}
            </button>
          ))}
        </div>
      )}
      <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 pb-4 pt-1">
        {groups.map((g) => {
          const Icon = ICONS[g.icon as keyof typeof ICONS] || LayoutDashboard;
          const children = childrenOf(g);
          const active =
            g.href === "/" ? path === "/" : groupForPath(path) === g.id;
          const expanded = openGroup === g.id && children.length > 0 && !rail;
          return (
            <div key={g.id}>
              <div
                className={cn(
                  "group flex items-center rounded-xl transition duration-150",
                  active
                    ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 font-semibold text-white shadow-[0_8px_24px_var(--glow),inset_0_1px_0_rgba(255,255,255,0.25)]"
                    : "text-muted hover:bg-[var(--hover)] hover:text-ink",
                  simples && "min-h-11"
                )}
              >
                <Link
                  href={g.href}
                  onClick={() => {
                    if (children.length) setOpenGroup(g.id);
                    onClose?.();
                  }}
                  title={rail ? g.label : undefined}
                  aria-label={rail ? g.label : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-[13px]",
                    rail && "justify-center px-0 py-3",
                    simples && "text-[13.5px]"
                  )}
                >
                  <span className="relative shrink-0">
                    <Icon
                      size={simples ? 18 : 16}
                      className={cn("transition", !active && "text-muted/80 group-hover:text-brass")}
                    />
                    {rail && g.badge && counts[g.badge] > 0 && (
                      <span className="absolute -right-2 -top-2 inline-flex min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-black">
                        {counts[g.badge]}
                      </span>
                    )}
                  </span>
                  {!rail && <span className="truncate">{profile.navLabels[g.href] || g.label}</span>}
                  {!rail && badge(g.badge)}
                </Link>
                {!rail && children.length > 0 && (
                  <button
                    type="button"
                    aria-label={`${expanded ? "Recolher" : "Expandir"} ${g.label}`}
                    aria-expanded={expanded}
                    onClick={() => setOpenGroup(expanded ? null : g.id)}
                    className={cn(
                      "mr-0.5 flex h-8 w-7 shrink-0 items-center justify-center rounded-lg transition",
                      active ? "text-white/85 hover:bg-white/15" : "text-muted hover:bg-[var(--hover)] hover:text-ink"
                    )}
                  >
                    <ChevronDown
                      size={15}
                      className={cn("transition-transform duration-150", expanded && "rotate-180")}
                    />
                  </button>
                )}
              </div>
              {expanded && (
                <div className="mb-1 ml-[1.65rem] mt-0.5 space-y-0.5 border-l border-line/60 pl-2">
                  {children.map((c) => {
                    const cActive = childActive(c.href);
                    return (
                      <Link
                        key={c.href + c.label}
                        href={childHref(c.href)}
                        onClick={onClose}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition",
                          simples && "min-h-9 text-[13px]",
                          cActive
                            ? "bg-brass/15 font-semibold text-ink"
                            : "text-muted hover:bg-[var(--hover)] hover:text-ink"
                        )}
                      >
                        <span className="truncate">{profile.childLabels[`${c.href.split("?")[0]}|${c.label}`] || c.label}</span>
                        {badge(c.badge)}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div
        className={cn(
          "space-y-3 border-t p-4",
          simples ? "border-white/10 bg-white/[0.03]" : "border-line/80 bg-[var(--hover)]",
          rail && "flex flex-col items-center px-2"
        )}
      >
        {!rail && <InstallButton />}
        <div className={cn("flex items-center gap-3", rail && "flex-col gap-2")}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-sm font-bold text-white shadow-[0_6px_16px_var(--glow)]">
            {initial}
          </span>
          {!rail && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                {user.role}
              </p>
            </div>
          )}
          <form action={logoutAction}>
            <button
              type="submit"
              aria-label="Sair"
              title="Sair"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-[var(--hover)] hover:text-ink"
            >
              <LogOut size={16} />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}

export function Sidebar(props: Parameters<typeof SidebarInner>[0]) {
  return (
    <Suspense fallback={null}>
      <SidebarInner {...props} />
    </Suspense>
  );
}
