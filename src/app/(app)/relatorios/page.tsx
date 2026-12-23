import { Card, PageHeader, Stat, TableWrap, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { OS_STATUS, type OsStatus } from "@/lib/constants";
import { startOfMonth, subMonths } from "date-fns";
import { guardArea } from "@/lib/actions/helpers";

export default async function RelatoriosPage() {
  await guardArea("/relatorios");
  const now = new Date();
  const m0 = startOfMonth(now);
  const m1 = startOfMonth(subMonths(now, 1));
  const [
    byStatus,
    payments0,
    payments1,
    topServices,
    techs,
    avg,
    salesByUser,
  ] = await Promise.all([
    prisma.workOrder.groupBy({ by: ["status"], _count: true }),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: "PAGO", paidAt: { gte: m0 } } }),
    prisma.payment.aggregate({
      _sum: { amount: true },
      where: { status: "PAGO", paidAt: { gte: m1, lt: m0 } },
    }),
    prisma.workOrderItem.groupBy({
      by: ["description"],
      where: { type: "SERVICO" },
      _count: true,
      _sum: { unitPrice: true },
      orderBy: { _count: { description: "desc" } },
      take: 8,
    }),
    prisma.user.findMany({
      where: { role: "TECNICO" },
      select: {
        id: true,
        name: true,
        commissionPercent: true,
        _count: { select: { workOrdersAsTech: true } },
      },
    }),
    prisma.workOrder.findMany({
      where: { finishedAt: { not: null }, startedAt: { not: null } },
      select: { startedAt: true, finishedAt: true, total: true },
    }),
    // Auditoria: vendas pagas do mês por usuário que vendeu.
    prisma.sale.groupBy({
      by: ["userId"],
      where: { status: "PAGA", createdAt: { gte: m0 } },
      _count: true,
      _sum: { total: true },
      orderBy: { _sum: { total: "desc" } },
    }),
  ]);
  const sellerNames = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: salesByUser.map((x) => x.userId) } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name])
  );

  const hours =
    avg.length === 0
      ? 0
      : avg.reduce((s, o) => s + (o.finishedAt!.getTime() - o.startedAt!.getTime()) / 36e5, 0) /
        avg.length;

  return (
    <div>
      <PageHeader
        kicker="Gestão"
        title="Relatórios"
        subtitle="Desempenho da oficina, ranking de serviços e produtividade técnica."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Faturamento este mês" value={money(payments0._sum.amount || 0)} tone="brass" />
        <Stat label="Mês anterior" value={money(payments1._sum.amount || 0)} />
        <Stat label="Tempo médio de reparo" value={`${hours.toFixed(1)} h`} hint={`${avg.length} OS concluídas`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card pad={false}>
          <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            OS por status
          </div>
          <TableWrap>
            <thead>
              <tr>
                <Th>Status</Th>
                <Th>Qtd</Th>
              </tr>
            </thead>
            <tbody>
              {byStatus.map((s) => (
                <tr key={s.status}>
                  <Td>{OS_STATUS[s.status as OsStatus]?.label || s.status}</Td>
                  <Td>{s._count}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        <Card pad={false}>
          <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Serviços mais feitos
          </div>
          <TableWrap>
            <thead>
              <tr>
                <Th>Serviço</Th>
                <Th>Qtd</Th>
              </tr>
            </thead>
            <tbody>
              {topServices.map((s) => (
                <tr key={s.description}>
                  <Td>{s.description}</Td>
                  <Td>{s._count}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      </div>
      <Card pad={false} className="mt-4">
        <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Vendas do mês por usuário
        </div>
        <TableWrap>
          <thead>
            <tr>
              <Th>Vendedor</Th>
              <Th>Vendas</Th>
              <Th>Total</Th>
            </tr>
          </thead>
          <tbody>
            {salesByUser.length === 0 && (
              <tr>
                <Td className="text-muted">Nenhuma venda paga neste mês.</Td>
                <Td>—</Td>
                <Td>—</Td>
              </tr>
            )}
            {salesByUser.map((x) => (
              <tr key={x.userId}>
                <Td className="font-medium">{sellerNames.get(x.userId) || "não registrado"}</Td>
                <Td>{x._count}</Td>
                <Td>{money(x._sum.total || 0)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <Card pad={false} className="mt-4">
        <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Produtividade da bancada
        </div>
        <TableWrap>
          <thead>
            <tr>
              <Th>Técnico</Th>
              <Th>OS no histórico</Th>
              <Th>Comissão %</Th>
            </tr>
          </thead>
          <tbody>
            {techs.map((t) => (
              <tr key={t.id}>
                <Td className="font-medium">{t.name}</Td>
                <Td>{t._count.workOrdersAsTech}</Td>
                <Td>{t.commissionPercent}%</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}
