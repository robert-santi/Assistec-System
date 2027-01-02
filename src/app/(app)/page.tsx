import Link from "next/link";
import {
  BarChart3,
  ClipboardList,
  FileSpreadsheet,
  MessageCircle,
  Package,
  Settings,
  ShoppingCart,
  Smartphone,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { canAccessArea } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { SimpleDashboard } from "@/components/simple-dashboard";
import { DaySummaryCard } from "@/components/day-summary-card";
import { getBranchProfile } from "@/lib/branch-server";

function tilesFor(p: Awaited<ReturnType<typeof getBranchProfile>>) {
  return [
  { href: "/pdv", label: "PDV", icon: ShoppingCart, color: "from-[#1f8a4d] to-[#3ddc97]", featured: true },
  { href: "/os/nova", label: p.newOsLabel, icon: Wrench, color: "from-[#0d63d8] to-[#2b8fff]" },
  { href: "/os", label: p.osLabel, icon: ClipboardList, color: "from-[#5b4bdb] to-[#8b7cff]" },
  { href: "/clientes", label: p.customerLabel, icon: Users, color: "from-[#b45309] to-[#f5c518]" },
  { href: "/estoque", label: "Produtos", icon: Package, color: "from-[#0f6e6b] to-[#2dd4bf]" },
  ...(p.features.followUp ? [{ href: "/follow-up", label: p.followUpLabel, icon: MessageCircle, color: "from-[#9f1239] to-[#fb7185]" }] : []),
  { href: "/orcamentos", label: p.quoteLabel, icon: FileSpreadsheet, color: "from-[#1e3a8a] to-[#60a5fa]" },
  { href: "/equipamentos", label: p.deviceLabel, icon: Smartphone, color: "from-[#334155] to-[#94a3b8]" },
  { href: "/financeiro", label: "Financeiro", icon: Wallet, color: "from-[#365314] to-[#a3e635]" },
  { href: "/painel", label: "Indicadores", icon: BarChart3, color: "from-[#4c1d95] to-[#c4b5fd]" },
  { href: "/configuracoes", label: "Ajustes", icon: Settings, color: "from-[#3f3f46] to-[#a1a1aa]" },
  ];
}

export default async function HomeLauncher({
  searchParams,
}: {
  searchParams: Promise<{ acesso?: string }>;
}) {
  const session = await getSession();
  const { acesso } = await searchParams;
  const me = session
    ? await prisma.user.findUnique({
        where: { id: session.id },
        select: { role: true, uiMode: true, hideValues: true },
      })
    : null;
  const role = me?.role || session?.role || "";
  const profile = await getBranchProfile();
  const first = session?.name.split(" ")[0] || "aí";
  // Modo Simples: dashboard enxuta. O Geral continua igual abaixo.
  if (me?.uiMode === "SIMPLES") {
    return (
      <>
        {acesso === "negado" && (
          <p className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-200">
            Seu usuário não tem acesso àquela área. Fale com o administrador
            se precisar dela.
          </p>
        )}
        <DaySummaryCard role={role} hideValues={Boolean(me?.hideValues)} />
        <SimpleDashboard firstName={first} branch={profile.id} />
      </>
    );
  }
  return (
    <div className="flex flex-col items-center px-2 py-4">
      <DaySummaryCard role={role} hideValues={Boolean(me?.hideValues)} />
      <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">Assistec System</p>
      <h1 className="display mt-2 text-center text-3xl text-ink sm:text-4xl">Olá, {first}</h1>
      <p className="mt-1 text-center text-sm text-muted">O que você vai fazer agora?</p>
      {acesso === "negado" && (
        <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-200">
          Seu usuário não tem acesso àquela área. Fale com o administrador se
          precisar dela.
        </p>
      )}

      <div className="mt-8 grid w-full max-w-3xl grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4">
        {tilesFor(profile).filter((t) => canAccessArea(role, t.href)).map((t) => {
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              className="group flex flex-col items-center gap-2 rounded-3xl p-1"
            >
              <span
                className={`flex size-[4.6rem] items-center justify-center rounded-[1.6rem] bg-gradient-to-br shadow-[0_10px_28px_rgba(0,0,0,.28)] transition group-active:scale-95 sm:size-24 ${t.color} ${t.featured ? "ring-2 ring-white/40" : ""}`}
              >
                <Icon className="size-8 text-white sm:size-10" strokeWidth={1.75} />
              </span>
              <span className="text-center text-[11px] font-semibold text-ink sm:text-sm">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
