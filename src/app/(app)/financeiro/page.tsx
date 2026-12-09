import { Card, PageHeader, Stat, TableWrap, Td, Th, Badge, Button } from "@/components/ui";
import { PayableForm, QuickPaymentForm } from "@/components/forms/simple-forms";
import { prisma } from "@/lib/prisma";
import { money, dateOnly, dateTime } from "@/lib/format";
import { payPayable } from "@/lib/actions/finance";
import { startOfMonth } from "date-fns";

export default async function FinanceiroPage() {
  const monthStart = startOfMonth(new Date());
  const [payments, payables, customers, suppliers, monthPay] = await Promise.all([
    prisma.payment.findMany({
      orderBy: { paidAt: "desc" },
      take: 20,
      include: { customer: true, workOrder: true },
    }),
    prisma.payable.findMany({ orderBy: { dueDate: "asc" }, include: { supplier: true } }),
    prisma.customer.findMany({ orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ orderBy: { name: "asc" } }),
    prisma.payment.findMany({ where: { status: "PAGO", paidAt: { gte: monthStart } } }),
  ]);
  const inMonth = monthPay.reduce((s, p) => s + p.amount, 0);
  const openPay = payables.filter((p) => p.status === "ABERTO").reduce((s, p) => s + p.amount, 0);
  const byMethod: Record<string, number> = {};
  for (const p of monthPay) byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
  const receive = await prisma.workOrder.aggregate({
    _sum: { total: true },
    where: { paymentStatus: { not: "PAGO" }, status: { not: "CANCELADA" } },
  });

  return (
    <div>
      <PageHeader
        kicker="Caixa"
        title="Financeiro"
        subtitle="Entradas, contas a pagar e contas a receber da oficina."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Entradas no mês" value={money(inMonth)} tone="ok" />
        <Stat label="A receber (OS)" value={money(receive._sum.total || 0)} tone="warn" />
        <Stat label="Contas a pagar" value={money(openPay)} tone="danger" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Mix de recebimento (mês)
          </p>
          <ul className="space-y-1 text-sm">
            {Object.entries(byMethod).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{k}</span>
                <span className="font-medium">{money(v)}</span>
              </li>
            ))}
            {Object.keys(byMethod).length === 0 && <li className="text-muted">Sem lançamentos.</li>}
          </ul>
        </Card>
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Entrada avulsa</p>
          <QuickPaymentForm customers={customers} />
        </Card>
      </div>
      <Card pad={false} className="mt-4">
        <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Últimos recebimentos
        </div>
        <TableWrap>
          <thead>
            <tr>
              <Th>Quando</Th>
              <Th>Cliente</Th>
              <Th>OS</Th>
              <Th>Forma</Th>
              <Th>Valor</Th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <Td>{dateTime(p.paidAt)}</Td>
                <Td>{p.customer?.name || "—"}</Td>
                <Td>{p.workOrder?.number || "—"}</Td>
                <Td>{p.method}</Td>
                <Td className="font-medium">{money(p.amount)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <Card className="mt-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Contas a pagar</p>
        <PayableForm suppliers={suppliers} />
        <ul className="mt-4 divide-y divide-line text-sm">
          {payables.map((p) => (
            <li key={p.id} className="flex items-center justify-between py-2">
              <div>
                <p className="font-medium">{p.description}</p>
                <p className="text-xs text-muted">
                  {p.supplier?.name || "—"} · vence {dateOnly(p.dueDate)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge color={p.status === "PAGO" ? "emerald" : "amber"}>{p.status}</Badge>
                <span className="font-semibold">{money(p.amount)}</span>
                {p.status !== "PAGO" && (
                  <form action={payPayable.bind(null, p.id)}>
                    <Button size="sm" variant="outline">Pagar</Button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
