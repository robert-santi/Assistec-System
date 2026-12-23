import { Card, PageHeader, Stat, TableWrap, Td, Th, Badge, Button } from "@/components/ui";
import { PayableForm, QuickPaymentForm } from "@/components/forms/simple-forms";
import { prisma } from "@/lib/prisma";
import { money, dateOnly, dateTime } from "@/lib/format";
import { payPayable } from "@/lib/actions/finance";
import { settleOpenSale } from "@/lib/actions/cash";
import { startOfMonth } from "date-fns";
import { guardArea } from "@/lib/actions/helpers";

export default async function FinanceiroPage() {
  await guardArea("/financeiro");
  const monthStart = startOfMonth(new Date());
  const [payments, payables, customers, suppliers, monthPay] = await Promise.all([
    prisma.payment.findMany({
      orderBy: { paidAt: "desc" },
      take: 20,
      include: {
        customer: { select: { name: true } },
        workOrder: { select: { number: true } },
        user: { select: { name: true } },
      },
    }),
    prisma.payable.findMany({
      orderBy: { dueDate: "asc" },
      include: { supplier: { select: { name: true } } },
    }),
    prisma.customer.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.supplier.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.payment.findMany({
      where: { status: "PAGO", paidAt: { gte: monthStart } },
      select: { amount: true, method: true },
    }),
  ]);
  const inMonth = monthPay.reduce((s, p) => s + p.amount, 0);
  const openPay = payables.filter((p) => p.status === "ABERTO").reduce((s, p) => s + p.amount, 0);
  const byMethod: Record<string, number> = {};
  for (const p of monthPay) byMethod[p.method] = (byMethod[p.method] || 0) + p.amount;
  const receive = await prisma.workOrder.aggregate({
    _sum: { total: true },
    where: { paymentStatus: { not: "PAGO" }, status: { not: "CANCELADA" } },
  });
  const openSales = await prisma.sale.findMany({
    where: { status: "EM_ABERTO" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { name: true } } },
  });
  const openSalesTotal = openSales.reduce((s, x) => s + x.total, 0);
  const receiveOs = receive._sum.total || 0;
  const customerName = new Map(customers.map((c) => [c.id, c.name]));

  return (
    <div>
      <PageHeader
        kicker="Caixa"
        title="Financeiro"
        subtitle="Entradas, contas a pagar e contas a receber da oficina."
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Entradas no mês" value={money(inMonth)} tone="ok" />
        <Stat
          label="A receber"
          value={money(receiveOs + openSalesTotal)}
          hint={`OS ${money(receiveOs)} · Caixa em aberto ${money(openSalesTotal)}`}
          tone="warn"
        />
        <Stat label="Contas a pagar" value={money(openPay)} tone="danger" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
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
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Entrada avulsa</p>
          <QuickPaymentForm customers={customers} />
        </Card>
      </div>
      <Card className="mt-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Vendas em aberto (caixa)
          </p>
          {openSales.length > 0 && (
            <span className="tnum text-sm font-semibold text-warn">{money(openSalesTotal)}</span>
          )}
        </div>
        {openSales.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma venda em aberto no caixa.</p>
        ) : (
          <ul className="divide-y divide-line/60 text-sm">
            {openSales.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">
                    {s.number}
                    <span className="text-muted">
                      {" "}· {(s.customerId && customerName.get(s.customerId)) || "Cliente não identificado"}
                    </span>
                  </p>
                  <p className="text-xs text-muted">{dateTime(s.createdAt)} · vendido por {s.user?.name || "não registrado"}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="tnum font-semibold">{money(s.total)}</span>
                  <form action={settleOpenSale.bind(null, s.id)} className="flex items-center gap-2">
                    <select
                      name="method"
                      defaultValue="DINHEIRO"
                      aria-label="Forma de recebimento"
                      className="h-9 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none transition hover:border-brass/35 focus:border-brass/60 focus:ring-4 focus:ring-brass/15"
                    >
                      <option value="DINHEIRO">Dinheiro</option>
                      <option value="PIX">PIX</option>
                      <option value="DEBITO">Débito</option>
                      <option value="CREDITO">Crédito</option>
                    </select>
                    <Button size="sm" type="submit">Dar baixa</Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card pad={false} className="mt-4">
        <div className="px-5 py-4 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Últimos recebimentos
        </div>
        <TableWrap>
          <thead>
            <tr>
              <Th>Quando</Th>
              <Th>Cliente</Th>
              <Th>OS</Th>
              <Th>Forma</Th>
              <Th>Recebido por</Th>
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
                <Td>{p.user?.name || "—"}</Td>
                <Td className="font-medium">{money(p.amount)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <Card className="mt-4">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Contas a pagar</p>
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
