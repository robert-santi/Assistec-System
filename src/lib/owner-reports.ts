// Relatórios do Painel do administrador (Fase 1, somente leitura).
//
// Função pura: recebe linhas já enxutas do banco local (select estreito no
// owner-sync) e monta o bloco `reports` do espelho. Ficar pura permite
// testar as somas com dados fictícios sem banco (scripts/test-owner-panel).
//
// O que NUNCA entra aqui: senha/hash de funcionário, senha do aparelho,
// foto de OS, CPF/documento, IMEI/série, defeito/diagnóstico e custo de
// produto/venda. Comissão é estimada sobre o preço de venda (percentual
// do vendedor), nunca sobre custo/margem. Valor de estoque é a preço de
// venda (varejo), pela mesma decisão de não subir custo.

export const REPORT_PERIOD_DAYS = 90;
export const MAX_REPORT_SALES = 2000;
export const MAX_REPORT_RECEIPTS = 2000;
export const MAX_TOP_SOLD = 10;
export const MAX_UPCOMING_PAYABLES = 20;

export type ReportSaleRow = {
  total: number;
  paymentMethod: string;
  createdAt: Date;
  sellerName: string;
  commissionPercent: number;
};
export type ReportReceiptRow = {
  amount: number;
  method: string;
  paidAt: Date;
};
export type ReportOrderRow = {
  status: string;
  total: number;
  balance: number;
  createdAt: Date;
  deliveredAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  forecastAt: Date | null;
};
export type ReportProductRow = {
  name: string;
  stock: number;
  minStock: number;
  salePrice: number;
};
export type ReportSoldItemRow = {
  description: string;
  qty: number;
  unitPrice: number;
};
export type ReportPayableRow = {
  description: string;
  amount: number;
  dueDate: Date;
  supplierName: string;
};

export type OwnerReportsInput = {
  now: Date;
  sales: ReportSaleRow[]; // pagas, últimos REPORT_PERIOD_DAYS dias
  receipts: ReportReceiptRow[]; // pagamentos de OS/nota pagos no período
  orders: ReportOrderRow[]; // abertas + período (status/total/saldo/datas)
  products: ReportProductRow[]; // ativos
  soldItems: ReportSoldItemRow[]; // itens de vendas pagas no período
  payables: ReportPayableRow[]; // contas a pagar em aberto
  openSalesTotal: number; // vendas EM_ABERTO (a receber no balcão)
  salesTruncated: boolean;
  receiptsTruncated: boolean;
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

// Dia local da loja (o PC roda no fuso da loja): YYYY-MM-DD.
export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const OPEN_STATUSES = new Set([
  "ABERTA",
  "TRIAGEM",
  "DIAGNOSTICO",
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_PECA",
  "EM_REPARO",
  "CONTROLE_QUALIDADE",
  "PRONTA",
  "GARANTIA",
]);

export function buildOwnerReports(input: OwnerReportsInput) {
  const { now } = input;
  const since = new Date(now.getTime() - REPORT_PERIOD_DAYS * 24 * 60 * 60 * 1000);

  // Vendas/recebimentos linha a linha (teto do contrato): a página filtra
  // o período (hoje/7/30/90) e soma no aparelho do dono, sem nova chamada.
  const sales = input.sales.slice(0, MAX_REPORT_SALES).map((s) => ({
    date: localDayKey(s.createdAt),
    total: round2(s.total),
    method: s.paymentMethod,
    seller: s.sellerName.slice(0, 80),
    commissionPercent: round2(s.commissionPercent),
  }));
  const receipts = input.receipts.slice(0, MAX_REPORT_RECEIPTS).map((r) => ({
    date: localDayKey(r.paidAt),
    total: round2(r.amount),
    method: r.method,
  }));

  // OS: resumo por status (todas), abertas/prontas/atrasadas e tempo médio
  // de reparo (início → conclusão) das concluídas no período.
  const byStatusMap = new Map<string, { status: string; count: number; total: number; balance: number }>();
  let openCount = 0;
  let readyCount = 0;
  let lateCount = 0;
  let openedInPeriod = 0;
  let deliveredInPeriod = 0;
  let receivableOrders = 0;
  const repairHours: number[] = [];
  const osDailyMap = new Map<string, { date: string; opened: number; delivered: number }>();
  const osDaily = (d: Date) => {
    const key = localDayKey(d);
    let row = osDailyMap.get(key);
    if (!row) {
      row = { date: key, opened: 0, delivered: 0 };
      osDailyMap.set(key, row);
    }
    return row;
  };
  for (const os of input.orders) {
    const row = byStatusMap.get(os.status) ?? {
      status: os.status,
      count: 0,
      total: 0,
      balance: 0,
    };
    row.count += 1;
    row.total = round2(row.total + os.total);
    row.balance = round2(row.balance + Math.max(0, os.balance));
    byStatusMap.set(os.status, row);

    if (OPEN_STATUSES.has(os.status)) {
      openCount += 1;
      receivableOrders = round2(receivableOrders + Math.max(0, os.balance));
      if (os.forecastAt && os.forecastAt < now && os.status !== "PRONTA") lateCount += 1;
    }
    if (os.status === "PRONTA") readyCount += 1;
    if (os.createdAt >= since) {
      openedInPeriod += 1;
      osDaily(os.createdAt).opened += 1;
    }
    if (os.deliveredAt && os.deliveredAt >= since) {
      deliveredInPeriod += 1;
      osDaily(os.deliveredAt).delivered += 1;
    }
    if (
      os.startedAt &&
      os.finishedAt &&
      os.finishedAt >= since &&
      os.finishedAt > os.startedAt
    ) {
      repairHours.push((os.finishedAt.getTime() - os.startedAt.getTime()) / 3_600_000);
    }
  }

  // Estoque a preço de venda (custo não sobe) + giro pelos itens vendidos.
  let retailValue = 0;
  let units = 0;
  let lowCount = 0;
  let outCount = 0;
  for (const p of input.products) {
    if (p.stock > 0) {
      retailValue = round2(retailValue + p.stock * p.salePrice);
      units = round2(units + p.stock);
    }
    if (p.stock <= 0) outCount += 1;
    if (p.stock <= p.minStock) lowCount += 1;
  }
  const soldMap = new Map<string, { name: string; qty: number; total: number }>();
  let soldQty = 0;
  for (const item of input.soldItems) {
    const name = item.description.slice(0, 120) || "Item";
    const row = soldMap.get(name) ?? { name, qty: 0, total: 0 };
    row.qty = round2(row.qty + item.qty);
    row.total = round2(row.total + item.qty * item.unitPrice);
    soldMap.set(name, row);
    soldQty = round2(soldQty + item.qty);
  }
  const topSold = [...soldMap.values()]
    .sort((a, b) => b.qty - a.qty || b.total - a.total)
    .slice(0, MAX_TOP_SOLD);

  // Financeiro: a receber (saldo de OS abertas + vendas em aberto) e a
  // pagar (vencido, próximos 30 dias e a lista das próximas contas).
  const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  let payableOpen = 0;
  let payableOverdue = 0;
  let payableNext30 = 0;
  for (const p of input.payables) {
    payableOpen = round2(payableOpen + p.amount);
    if (p.dueDate < now) payableOverdue = round2(payableOverdue + p.amount);
    else if (p.dueDate <= in30) payableNext30 = round2(payableNext30 + p.amount);
  }
  const upcomingPayables = [...input.payables]
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
    .slice(0, MAX_UPCOMING_PAYABLES)
    .map((p) => ({
      description: p.description.slice(0, 120),
      supplier: p.supplierName.slice(0, 80),
      amount: round2(p.amount),
      dueDate: p.dueDate.toISOString(),
      overdue: p.dueDate < now,
    }));

  return {
    periodDays: REPORT_PERIOD_DAYS,
    sales,
    receipts,
    salesTruncated: input.salesTruncated || input.sales.length > MAX_REPORT_SALES,
    receiptsTruncated:
      input.receiptsTruncated || input.receipts.length > MAX_REPORT_RECEIPTS,
    os: {
      byStatus: [...byStatusMap.values()].sort((a, b) => b.count - a.count),
      openCount,
      readyCount,
      lateCount,
      openedInPeriod,
      deliveredInPeriod,
      avgRepairHours: repairHours.length
        ? round2(repairHours.reduce((s, v) => s + v, 0) / repairHours.length)
        : null,
      avgRepairCount: repairHours.length,
      daily: [...osDailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    },
    stock: {
      retailValue,
      units,
      totalProducts: input.products.length,
      lowCount,
      outCount,
      soldQtyInPeriod: soldQty,
      topSold,
    },
    finance: {
      receivableOrders,
      receivableOpenSales: round2(Math.max(0, input.openSalesTotal)),
      receivableTotal: round2(receivableOrders + Math.max(0, input.openSalesTotal)),
      payableOpen,
      payableOverdue,
      payableNext30,
      upcomingPayables,
    },
  };
}

export type OwnerReports = ReturnType<typeof buildOwnerReports>;
