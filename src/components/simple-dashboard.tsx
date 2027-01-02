import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Hourglass,
  Package,
  ShoppingCart,
  Wrench,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { branchProfile, branchStatusLabel } from "@/lib/branch";

// Dashboard do modo Simples: poucos cartões grandes em vidro fosco leve
// (blur só nos cartões), contraste alto, um assunto por cartão. Mesmos
// dados do Geral — só a apresentação muda.
const glass =
  "rounded-3xl border border-white/10 bg-[linear-gradient(150deg,color-mix(in_srgb,var(--card-1)_78%,transparent),color-mix(in_srgb,var(--card-2)_88%,transparent))] shadow-[0_18px_44px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.07)] backdrop-blur-md transition duration-150 hover:border-brass/40";

export async function SimpleDashboard({ firstName, branch }: { firstName: string; branch?: string }) {
  const profile = branchProfile(branch);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [abertas, prontas, aguardandoPeca, estoqueBaixoRows, vendasHoje, recentes] =
    await Promise.all([
      prisma.workOrder.count({
        where: { status: { notIn: ["ENTREGUE", "CANCELADA", "PRONTA"] } },
      }),
      prisma.workOrder.count({ where: { status: "PRONTA" } }),
      prisma.workOrder.count({ where: { status: "AGUARDANDO_PECA" } }),
      prisma.$queryRawUnsafe<{ total: number }[]>(
        "SELECT COUNT(*) AS total FROM Product WHERE active = 1 AND stock <= minStock"
      ),
      prisma.sale.aggregate({
        where: { status: "PAGA", createdAt: { gte: startOfDay } },
        _count: true,
        _sum: { total: true },
      }),
      prisma.workOrder.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          number: true,
          status: true,
          customer: { select: { name: true } },
          device: { select: { brand: true, model: true } },
        },
      }),
    ]);
  const estoqueBaixo = Number(estoqueBaixoRows[0]?.total || 0);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  const cards = [
    {
      href: "/os",
      icon: ClipboardList,
      value: String(abertas),
      label: `${profile.osLabel} em aberto`,
      hint: `Tudo que ainda não foi entregue.`,
      tone: "bg-brass/20 text-brass",
    },
    {
      href: "/os?status=PRONTA",
      icon: CheckCircle2,
      value: String(prontas),
      label: profile.readyLabel,
      hint: `Esperando o ${profile.customerSingular.toLowerCase()} passar na loja.`,
      tone: "bg-emerald-500/20 text-emerald-300",
    },
    {
      href: "/os?status=AGUARDANDO_PECA",
      icon: Hourglass,
      value: String(aguardandoPeca),
      label: profile.statusLabels.AGUARDANDO_PECA,
      hint: "Parado esperando chegar.",
      tone: "bg-amber-500/20 text-amber-300",
    },
    {
      href: "/pdv",
      icon: ShoppingCart,
      value: money(vendasHoje._sum.total || 0),
      label: "Caixa do dia",
      hint: `${vendasHoje._count} venda(s) hoje.`,
      tone: "bg-violet-500/20 text-violet-300",
    },
    {
      href: "/estoque?filtro=baixo",
      icon: Package,
      value: String(estoqueBaixo),
      label: "Estoque baixo",
      hint: "Itens abaixo do mínimo, vale conferir.",
      tone: "bg-rose-500/20 text-rose-300",
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl">
      <h1 className="display text-3xl text-ink sm:text-4xl">
        {greeting}, {firstName}
      </h1>
      <p className="mt-1 text-sm text-muted">
        {new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(new Date())} ·
        modo Simples
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <Link
          href="/os/nova?simples=1"
          className="group flex min-h-44 flex-col justify-center rounded-3xl border border-white/15 bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 p-6 text-white shadow-[0_20px_48px_var(--glow)] backdrop-blur-md transition duration-150 hover:brightness-110 md:col-span-2"
        >
          <span className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/20">
              <Wrench className="size-7" />
            </span>
            <span>
              <span className="display block text-2xl sm:text-3xl">
                {profile.newOsLabel}
              </span>
              <span className="mt-1 block text-sm text-white/85">
                {profile.customerSingular} → {profile.deviceSingular.toLowerCase()} → {profile.features.devicePassword ? "defeito e senha" : profile.defectLabel.toLowerCase()} → impressão. Quatro
                janelas, sem se perder.
              </span>
            </span>
            <ArrowRight className="ml-auto size-6 shrink-0 transition group-hover:translate-x-1" />
          </span>
        </Link>
        {cards.slice(0, 1).map((c) => (
          <DashCard key={c.label} {...c} />
        ))}
        {cards.slice(1).map((c) => (
          <DashCard key={c.label} {...c} />
        ))}
      </div>

      <h2 className="mt-8 text-lg font-bold text-ink">
        {profile.osLabel} recentes{" "}
        <span className="text-sm font-normal text-muted">toque para abrir</span>
      </h2>
      <div className={`${glass} mt-3 divide-y divide-line/50`}>
        {recentes.length === 0 ? (
          <p className="p-5 text-sm text-muted">
            Nada por aqui ainda. Toque em “{profile.newOsLabel}” para abrir o
            primeiro.
          </p>
        ) : (
          recentes.map((os) => (
            <Link
              key={os.id}
              href={`/os/${os.id}`}
              className="flex min-h-14 items-center gap-3 px-5 py-3 transition hover:bg-[var(--hover)]"
            >
              <span className="font-mono text-sm font-bold text-brass">{os.number}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">
                  {os.customer.name}
                </span>
                <span className="block truncate text-xs text-muted">
                  {os.device.brand} {os.device.model}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-brass/15 px-2.5 py-1 text-[11px] font-semibold text-ink">
                {branchStatusLabel(profile, os.status)}
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}

function DashCard({
  href,
  icon: Icon,
  value,
  label,
  hint,
  tone,
}: {
  href: string;
  icon: typeof ClipboardList;
  value: string;
  label: string;
  hint: string;
  tone: string;
}) {
  return (
    <Link href={href} className={`${glass} flex min-h-44 flex-col p-6`}>
      <span className={`flex size-11 items-center justify-center rounded-2xl ${tone}`}>
        <Icon className="size-5" />
      </span>
      <span className="display mt-4 text-4xl text-ink">{value}</span>
      <span className="mt-1 font-semibold text-ink">{label}</span>
      <span className="mt-0.5 text-sm text-muted">{hint}</span>
    </Link>
  );
}
