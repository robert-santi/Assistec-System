"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageCircle,
  Package,
  Settings,
  ShoppingCart,
  Smartphone,
  Truck,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { Logo } from "./logo";
import { NAV } from "@/lib/constants";
import { canAccessArea } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/lib/actions/auth";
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
  Wallet,
  Wrench,
  Truck,
  ListChecks,
  BarChart3,
  Settings,
};

export function Sidebar({
  user,
  companyName,
  showClose = false,
  onClose,
}: {
  user: { name: string; role: string; roleKey: string };
  companyName: string;
  showClose?: boolean;
  onClose?: () => void;
}) {
  const path = usePathname();
  const initial = user.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <aside className="no-print flex h-dvh w-full flex-col border-r border-line/80 bg-[linear-gradient(to_bottom,var(--side-1),var(--sidebar)_45%,var(--side-2))] text-ink">
      <div className="window-drag flex items-start justify-between gap-2 px-4 pt-5 sm:px-5">
        <Logo />
        <button
          type="button"
          className={cn(
            "window-no-drag flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-[var(--hover)] hover:text-ink",
            !showClose && "lg:hidden"
          )}
          onClick={onClose}
          aria-label="Fechar"
        >
          <X size={18} />
        </button>
      </div>
      <p className="truncate px-5 pb-1 pt-3 text-[13px] font-semibold text-ink/90">
        {companyName}
      </p>
      <p className="px-5 pb-4 text-[10px] font-bold uppercase tracking-[0.2em] text-muted/80">
        Menu
      </p>
      <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {NAV.filter((item) => canAccessArea(user.roleKey, item.href)).map((item) => {
          const Icon = ICONS[item.icon as keyof typeof ICONS];
          const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={cn(
                "group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition duration-150",
                active
                  ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 font-semibold text-white shadow-[0_8px_24px_var(--glow),inset_0_1px_0_rgba(255,255,255,0.25)]"
                  : "text-muted hover:bg-[var(--hover)] hover:text-ink"
              )}
            >
              <Icon
                size={16}
                className={cn("shrink-0 transition", !active && "text-muted/80 group-hover:text-brass")}
              />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 border-t border-line/80 bg-[var(--hover)] p-4">
        <InstallButton />
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-sm font-bold text-white shadow-[0_6px_16px_var(--glow)]">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              {user.role}
            </p>
          </div>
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
