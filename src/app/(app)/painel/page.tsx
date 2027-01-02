import Link from "next/link";
import { subDays, startOfMonth, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Card, PageHeader, Stat } from "@/components/ui";
import { StatusBadge, PayBadge } from "@/components/status-badge";
import { RevenueChart, StatusChart } from "@/components/dashboard-charts";
import { prisma } from "@/lib/prisma";
import { money, dateTime, waLink } from "@/lib/format";
import { markNotifiedAction } from "@/lib/actions/system";
import { emailConfigForUi, isValidEmail } from "@/lib/email";
import { OS_STATUS, type OsStatus } from "@/lib/constants";
import { guardArea } from "@/lib/actions/helpers";
import { getBranchProfile } from "@/lib/branch-server";
import { branchStatusLabel } from "@/lib/branch";


export default async function IndicadoresPage() {
  await guardArea("/painel");
  const profile = await getBranchProfile();
  const now = new Date();
  const monthStart = startOfMonth(now);
  const from14 = subDays(now, 13);

  const [
    openCount,
    readyCount,
    deliveredMonth,
    monthAgg,
    lowStock,
    recent,
    overdue,
    byStatus,
    payments14,
    techs,
    toReceive,
    openSalesReceive,
    waitingQuotes,
    pendingNotices,
    settings,
  ] = await Promise.all([
    prisma.workOrder.count({
      where: { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
    }),
    prisma.workOrder.count({ where: { status: "PRONTA" } }),
    prisma.workOrder.count({
      where: { status: "ENTREGUE", deliveredAt: { gte: monthStart } },
    }),
    prisma.payment.aggregate({
      _sum: { amount: true },
      _count: true,
      where: { status: "PAGO", paidAt: { gte: monthStart } },
    }),
    prisma.product.findMany({
      where: { active: true },
      orderBy: { stock: "asc" },
      take: 40,
      select: { id: true, name: true, stock: true, minStock: true },
    }),
    prisma.workOrder.findMany({
      take: 8,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        number: true,
        status: true,
        paymentStatus: true,
        customer: { select: { name: true } },
        device: { select: { brand: true, model: true } },
      },
    }),
    prisma.workOrder.findMany({
      where: {
        estimatedReadyAt: { lt: now },
        status: { notIn: ["ENTREGUE", "CANCELADA", "PRONTA"] },
      },
      select: { id: true, number: true, customer: { select: { name: true } } },
      take: 6,
    }),
    prisma.workOrder.groupBy({ by: ["status"], _count: true }),
    prisma.payment.findMany({
      where: { status: "PAGO", paidAt: { gte: from14 } },
      select: { amount: true, paidAt: true },
    }),
    prisma.user.findMany({
      where: { role: "TECNICO", active: true },
      select: {
        id: true,
        name: true,
        _count: { select: { workOrdersAsTech: { where: { status: { notIn: ["ENTREGUE", "CANCELADA"] } } } } },
      },
    }),
    prisma.workOrder.aggregate({
      _sum: { total: true },
      where: { paymentStatus: { not: "PAGO" }, status: { not: "CANCELADA" } },
    }),
    prisma.sale.aggregate({
      _sum: { total: true },
      where: { status: "EM_ABERTO" },
    }),
    prisma.workOrder.count({ where: { status: "AGUARDANDO_APROVACAO" } }),
    prisma.workOrder.findMany({
      where: { status: "PRONTA", notifiedAt: null },
      orderBy: { finishedAt: "asc" },
      include: {
        customer: { select: { name: true, phone: true, whatsapp: true, email: true } },
        device: { select: { brand: true, model: true } },
        payments: { where: { status: "PAGO" }, select: { amount: true } },
      },
    }),
    prisma.settings.findUnique({ where: { id: "main" }, select: { tradeName: true } }),
  ]);

  const revenue = monthAgg._sum.amount || 0;
  const ticket = monthAgg._count ? revenue / monthAgg._count : 0;
  const low = lowStock.filter((p) => p.stock <= p.minStock);

  const days: { day: string; total: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = subDays(now, i);
    const key = format(d, "yyyy-MM-dd");
    const total = payments14
      .filter((p) => format(p.paidAt, "yyyy-MM-dd") === key)
      .reduce((s, p) => s + p.amount, 0);
    days.push({ day: format(d, "dd/MM", { locale: ptBR }), total });
  }

  const statusData = byStatus.map((s) => ({
    name: branchStatusLabel(profile, s.status),
    qtd: s._count,
  }));

  return (
    <div>
      <PageHeader
        kicker="Indicadores"
        title={profile.id === "ASSISTENCIA" ? "Oficina agora" : "Loja agora"}
        subtitle={`Visão ao vivo de ${profile.osLabel.toLowerCase()}, caixa do mês, estoque crítico e fila da equipe.`}
        actions={
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-xl border border-line px-4 text-sm font-medium"
          >
            Início
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={`${profile.osLabel} em andamento`} value={String(openCount)} hint={`${readyCount} ${profile.readyLabel.toLowerCase()}`} />
        <Stat label="Faturamento do mês" value={money(revenue)} hint={`${deliveredMonth} entregas`} tone="brass" />
        <Stat label="Ticket médio" value={money(ticket)} hint="pagamentos no mês" />
        <Stat
          label="A receber"
          value={money((toReceive._sum.total || 0) + (openSalesReceive._sum.total || 0))}
          hint={`${profile.osSingular} ${money(toReceive._sum.total || 0)} · Caixa ${money(openSalesReceive._sum.total || 0)}`}
          tone={(toReceive._sum.total || 0) + (openSalesReceive._sum.total || 0) ? "warn" : "ok"}
        />
      </div>

      {pendingNotices.length > 0 && (
        <Card pad={false} className="mt-6">
          <div className="flex items-center justify-between px-5 py-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Avisos pendentes — {profile.readyLabel.toLowerCase()}
            </p>
            <span className="rounded-full bg-warn/15 px-2.5 py-0.5 text-xs font-bold text-warn">
              {pendingNotices.length}
            </span>
          </div>
          <div className="divide-y divide-line">
            {pendingNotices.map((os) => {
              const paid = os.payments.reduce((s, p) => s + p.amount, 0);
              const balance = Math.max(0, os.total - paid);
              const company = settings?.tradeName?.trim() || "Assistec System";
              const firstName = os.customer.name.split(" ")[0];
              const text =
                `Olá, ${firstName}! Aqui é da ${company}. ${profile.osSingular} ${os.number} ` +
                `(${os.device.brand} ${os.device.model}) está pronto para retirada.` +
                (balance > 0
                  ? ` Valor a pagar: ${money(balance)}.`
                  : " Não há saldo pendente.");
              const href = waLink(os.customer.whatsapp || os.customer.phone, text);
              const emailEnabled = emailConfigForUi().enabled;
              const emailChip =
                os.emailNotifyStatus === "ENVIADO" ? (
                  <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[11px] font-semibold text-ok">
                    Email ✓ enviado
                    {os.emailNotifiedAt ? ` ${dateTime(os.emailNotifiedAt)}` : ""}
                  </span>
                ) : os.emailNotifyStatus === "FALHOU" ? (
                  <span
                    className="rounded-full bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger"
                    title={os.emailNotifyError || undefined}
                  >
                    Email ✗ falhou
                  </span>
                ) : os.emailNotifyStatus === "SEM_EMAIL" || !isValidEmail(os.customer.email) ? (
                  emailEnabled ? (
                    <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-muted">
                      Sem email do {profile.customerSingular.toLowerCase()}
                    </span>
                  ) : null
                ) : emailEnabled ? (
                  <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">
                    Email pendente
                  </span>
                ) : null;
              return (
                <div
                  key={os.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                >
                  <div>
                    <Link href={`/os/${os.id}`} className="font-medium text-ink hover:underline">
                      {os.number}
                    </Link>
                    <p className="text-xs text-muted">
                      {os.customer.name} · {os.device.brand} {os.device.model} ·{" "}
                      {balance > 0 ? `a pagar ${money(balance)}` : "sem saldo"}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">
                        WhatsApp pendente
                      </span>
                      {emailChip}
                      {os.emailNotifyStatus === "FALHOU" && os.emailNotifyError && (
                        <span className="text-[11px] text-danger">{os.emailNotifyError}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 items-center rounded-xl bg-ok px-3 text-sm font-semibold text-white"
                      >
                        Avisar no WhatsApp
                      </a>
                    ) : (
                      <span className="text-xs font-medium text-danger">
                        Sem telefone válido
                      </span>
                    )}
                    <form action={markNotifiedAction}>
                      <input type="hidden" name="id" value={os.id} />
                      <button
                        type="submit"
                        className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-sm font-medium text-ink hover:bg-paper/60"
                      >
                        Marcar como avisado
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <div className="mt-6 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Entradas — 14 dias
          </p>
          <div className="mt-4">
            <RevenueChart data={days} />
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            {profile.osLabel} por status
          </p>
          <div className="mt-4">
            <StatusChart data={statusData} />
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card pad={false} className="lg:col-span-2">
          <div className="flex items-center justify-between px-5 py-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              {profile.osLabel} recentes
            </p>
            <Link href="/os" className="text-xs font-medium text-brass hover:underline">
              Ver todas
            </Link>
          </div>
          <div className="divide-y divide-line">
            {recent.map((os) => (
              <Link
                key={os.id}
                href={`/os/${os.id}`}
                className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-paper/60"
              >
                <div>
                  <p className="font-medium text-ink">{os.number}</p>
                  <p className="text-xs text-muted">
                    {os.customer.name} · {os.device.brand} {os.device.model}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <PayBadge status={os.paymentStatus} />
                  <StatusBadge status={os.status} branch={profile.id} />
                </div>
              </Link>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">{profile.followUpLabel}</p>
            <p className="display mt-2 text-3xl">{waitingQuotes}</p>
            <Link href="/follow-up" className="mt-2 inline-block text-xs font-semibold text-brass hover:underline">
              Cobrar agora
            </Link>
          </Card>
          <Card>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Carga da equipe
            </p>
            <ul className="mt-3 space-y-2">
              {techs.map((t) => (
                <li key={t.id} className="flex items-center justify-between text-sm">
                  <span>{t.name}</span>
                  <span className="rounded-full bg-paper-2 px-2 py-0.5 text-xs font-semibold">
                    {t._count.workOrdersAsTech} {profile.osSingular.toLowerCase()}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Atraso / prazo</p>
            <ul className="mt-3 space-y-2 text-sm">
              {overdue.length === 0 && <li className="text-muted">Nada atrasado.</li>}
              {overdue.map((os) => (
                <li key={os.id}>
                  <Link href={`/os/${os.id}`} className="font-medium text-danger hover:underline">
                    {os.number}
                  </Link>
                  <span className="text-muted"> · {os.customer.name}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Estoque crítico</p>
            <ul className="mt-3 space-y-2 text-sm">
              {low.slice(0, 6).map((p) => (
                <li key={p.id} className="flex justify-between">
                  <span>{p.name}</span>
                  <span className="font-semibold text-danger">{p.stock}</span>
                </li>
              ))}
              {low.length === 0 && <li className="text-muted">Tudo no nível.</li>}
            </ul>
          </Card>
        </div>
      </div>
      <p className="mt-6 text-[11px] text-muted">Atualizado {dateTime(now)}</p>
    </div>
  );
}
