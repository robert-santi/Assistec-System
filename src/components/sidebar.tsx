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
  onClose,
}: {
  user: { name: string; role: string };
  onClose?: () => void;
}) {
  const path = usePathname();
  return (
    <aside className="no-print flex h-dvh w-full flex-col border-r border-line bg-sidebar text-ink">
      <div className="flex items-start justify-between gap-2 px-4 py-4 sm:px-5 sm:py-5">
        <Logo />
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted lg:hidden"
          onClick={onClose}
          aria-label="Fechar"
        >
          <X size={18} />
        </button>
      </div>
      <p className="px-5 pb-3 text-[11px] leading-relaxed text-muted">
        Assistência especializada em iPhone
      </p>
      <nav className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {NAV.map((item) => {
          const Icon = ICONS[item.icon as keyof typeof ICONS];
          const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] transition",
                active
                  ? "bg-brass font-semibold text-white shadow-[0_8px_24px_var(--glow)]"
                  : "text-muted hover:bg-white/5 hover:text-white"
              )}
            >
              <Icon size={16} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 border-t border-line p-4">
        <InstallButton />
        <p className="truncate text-sm font-medium">{user.name}</p>
        <p className="text-[11px] uppercase tracking-wider text-muted">{user.role}</p>
        <form action={logoutAction}>
          <button className="text-xs font-semibold text-brass hover:underline">Sair</button>
        </form>
      </div>
    </aside>
  );
}
