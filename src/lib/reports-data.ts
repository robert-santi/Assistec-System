import { prisma } from "@/lib/prisma";
import { pctChange, previousPeriod, profitOf, round2 } from "@/lib/metrics";

// Números de gestão calculados sempre dos dados reais, com a MESMA
// definição no Início do dia, no Financeiro e nos Relatórios-pergunta:
// - Faturamento (recebido): pagamentos PAGO (OS, avulso, baixa de
//   recebível) + vendas do PDV pagas (pela data da baixa, se houve).
// - Lucro bruto: OS concluídas/entregues no período (total − custo de
//   peça interna e itens com custo) + vendas pagas (total − custo dos
//   itens). Desconto já está dentro do total.
// - Despesas: contas a pagar com baixa no período (paidAmount).
// Custo/lucro é dado interno: quem chama confere canSeeFinance antes.

export type PeriodMetrics = Awaited<ReturnType<typeof periodMetrics>>;

export async function periodMetrics(start: Date, end: Date) {
  const [payments, sales, finishedOrders, expenses] = await Promise.all([
    prisma.payment.findMany({
      where: { status: "PAGO", paidAt: { gte: start, lt: end } },
      select: { amount: true, method: true, workOrderId: true },
    }),
    prisma.sale.findMany({
      where: {
        status: "PAGA",
        OR: [
          { settledAt: { gte: start, lt: end } },
          { settledAt: null, createdAt: { gte: start, lt: end } },
        ],
      },
      select: {
        total: true,
        paymentMethod: true,
        items: { select: { qty: true, cost: true } },
        payments: { select: { method: true, amount: true } },
      },
    }),
    prisma.workOrder.findMany({
      where: {
        status: { not: "CANCELADA" },
        OR: [
          { finishedAt: { gte: start, lt: end } },
          { finishedAt: null, deliveredAt: { gte: start, lt: end } },
        ],
      },
      select: {
        total: true,
        items: { select: { qty: true, cost: true, type: true } },
      },
    }),
    prisma.payable.aggregate({
      where: { kind: "PAGAR", paidAmount: { gt: 0 }, paidAt: { gte: start, lt: end } },
      _sum: { paidAmount: true },
    }),
  ]);

  const paymentsTotal = round2(payments.reduce((s, p) => s + p.amount, 0));
  const salesTotal = round2(sales.reduce((s, x) => s + x.total, 0));
  const revenue = round2(paymentsTotal + salesTotal);

  const byMethod: Record<string, number> = {};
  for (const p of payments) byMethod[p.method] = round2((byMethod[p.method] || 0) + p.amount);
  for (const sale of sales) {
    if (sale.payments.length) {
      for (const p of sale.payments) {
        byMethod[p.method] = round2((byMethod[p.method] || 0) + p.amount);
      }
    } else if (sale.paymentMethod !== "EM_ABERTO") {
      // Venda antiga sem linhas de pagamento: vale a forma gravada.
      byMethod[sale.paymentMethod] = round2((byMethod[sale.paymentMethod] || 0) + sale.total);
    }
  }

  const osProfit = finishedOrders.reduce(
    (acc, os) => {
      const r = profitOf(os.total, os.items);
      return {
        total: round2(acc.total + os.total),
        cost: round2(acc.cost + r.cost),
        profit: round2(acc.profit + r.profit),
      };
    },
    { total: 0, cost: 0, profit: 0 }
  );
  const saleProfit = sales.reduce(
    (acc, sale) => {
      const r = profitOf(sale.total, sale.items);
      return {
        total: round2(acc.total + sale.total),
        cost: round2(acc.cost + r.cost),
        profit: round2(acc.profit + r.profit),
      };
    },
    { total: 0, cost: 0, profit: 0 }
  );
  const grossProfit = round2(osProfit.profit + saleProfit.profit);
  const grossBase = round2(osProfit.total + saleProfit.total);
  const expenseTotal = round2(expenses._sum.paidAmount || 0);
  const transactions = payments.length + sales.length;

  return {
    revenue,
    paymentsTotal,
    salesTotal,
    byMethod,
    transactions,
    ticket: transactions ? round2(revenue / transactions) : 0,
    os: { ...osProfit, count: finishedOrders.length },
    sales: { ...saleProfit, count: sales.length },
    grossProfit,
    grossCost: round2(osProfit.cost + saleProfit.cost),
    margin: grossBase > 0 ? (grossProfit / grossBase) * 100 : null,
    expenses: expenseTotal,
    result: round2(grossProfit - expenseTotal),
  };
}

export async function periodWithComparison(start: Date, end: Date) {
  const prev = previousPeriod(start, end);
  const [current, previous] = await Promise.all([
    periodMetrics(start, end),
    periodMetrics(prev.start, prev.end),
  ]);
  return {
    current,
    previous,
    change: {
      revenue: pctChange(current.revenue, previous.revenue),
      grossProfit: pctChange(current.grossProfit, previous.grossProfit),
      ticket: pctChange(current.ticket, previous.ticket),
    },
  };
}

/** Quem deve: saldo de OS, venda em aberto e recebível manual. */
export async function debtsData() {
  const [orders, openSales, receivables] = await Promise.all([
    prisma.workOrder.findMany({
      where: { status: { not: "CANCELADA" }, paymentStatus: { not: "PAGO" }, total: { gt: 0 } },
      select: {
        id: true,
        number: true,
        total: true,
        createdAt: true,
        customer: { select: { id: true, name: true, phone: true, whatsapp: true } },
        payments: { where: { status: "PAGO" }, select: { amount: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.sale.findMany({
      where: { status: "EM_ABERTO" },
      orderBy: { createdAt: "asc" },
      select: { id: true, number: true, total: true, createdAt: true, customerId: true },
    }),
    prisma.payable.findMany({
      where: { kind: "RECEBER", status: { in: ["ABERTO", "PARCIAL"] } },
      orderBy: { dueDate: "asc" },
      include: { customer: { select: { name: true } } },
    }),
  ]);
  const customerNames = new Map(
    (
      await prisma.customer.findMany({
        where: { id: { in: openSales.map((s) => s.customerId).filter(Boolean) as string[] } },
        select: { id: true, name: true },
      })
    ).map((c) => [c.id, c.name])
  );
  const osDebts = orders
    .map((os) => {
      const paid = os.payments.reduce((s, p) => s + p.amount, 0);
      return { ...os, paid: round2(paid), balance: round2(os.total - paid) };
    })
    .filter((os) => os.balance > 0.009);
  const receivableDebts = receivables.map((r) => ({
    ...r,
    balance: round2(r.amount - r.paidAmount),
  }));
  return {
    osDebts,
    openSales: openSales.map((s) => ({
      ...s,
      customerName: (s.customerId && customerNames.get(s.customerId)) || "Cliente não identificado",
    })),
    receivableDebts,
    total: round2(
      osDebts.reduce((s, x) => s + x.balance, 0) +
        openSales.reduce((s, x) => s + x.total, 0) +
        receivableDebts.reduce((s, x) => s + x.balance, 0)
    ),
  };
}

/** Bancada: OS por status/técnico e tempo médio de reparo no período. */
export async function benchData(start: Date, end: Date) {
  const [byStatus, techs, finished] = await Promise.all([
    prisma.workOrder.groupBy({ by: ["status"], _count: true }),
    prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true, commissionPercent: true },
      orderBy: { name: "asc" },
    }),
    prisma.workOrder.findMany({
      where: {
        status: { not: "CANCELADA" },
        OR: [
          { finishedAt: { gte: start, lt: end } },
          { finishedAt: null, deliveredAt: { gte: start, lt: end } },
        ],
      },
      select: {
        technicianId: true,
        total: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        deliveredAt: true,
        items: { select: { qty: true, cost: true } },
      },
    }),
  ]);
  const openByTech = await prisma.workOrder.groupBy({
    by: ["technicianId"],
    where: { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
    _count: true,
  });
  const openMap = new Map(openByTech.map((x) => [x.technicianId, x._count]));

  const hoursOf = (os: (typeof finished)[number]) => {
    const endAt = os.finishedAt || os.deliveredAt;
    if (!endAt) return null;
    const begin = os.startedAt || os.createdAt;
    const h = (endAt.getTime() - begin.getTime()) / 36e5;
    return h >= 0 ? h : null;
  };
  const allHours = finished.map(hoursOf).filter((h): h is number => h !== null);

  const byTech = techs
    .map((t) => {
      const mine = finished.filter((os) => os.technicianId === t.id);
      const hours = mine.map(hoursOf).filter((h): h is number => h !== null);
      const total = round2(mine.reduce((s, os) => s + os.total, 0));
      const profit = round2(mine.reduce((s, os) => s + profitOf(os.total, os.items).profit, 0));
      return {
        ...t,
        open: openMap.get(t.id) || 0,
        finished: mine.length,
        total,
        profit,
        avgHours: hours.length ? hours.reduce((s, h) => s + h, 0) / hours.length : null,
      };
    })
    .filter((t) => t.open > 0 || t.finished > 0 || t.role === "TECNICO");

  return {
    byStatus,
    byTech,
    finishedCount: finished.length,
    avgHours: allHours.length ? allHours.reduce((s, h) => s + h, 0) / allHours.length : null,
    unassignedFinished: finished.filter((os) => !os.technicianId).length,
  };
}
