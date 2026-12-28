// Cálculos puros de gestão (Fase 1 comparativo): lucro/margem da OS e
// da venda, comparação de período, parcelas/recorrência do financeiro,
// IMEI de aparelho-mercadoria e validação do pagamento múltiplo do PDV.
// Sem acesso a banco aqui — testável isolado (scripts/test-fase1.ts).

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export type CostItem = { qty: number; cost: number; type?: string };

/** Custo interno da OS: peça interna + qualquer item com custo lançado. */
export function orderCost(items: CostItem[]): number {
  return round2(items.reduce((s, i) => s + i.qty * (i.cost || 0), 0));
}

export function profitOf(total: number, items: CostItem[]) {
  const cost = orderCost(items);
  const profit = round2(total - cost);
  const margin = total > 0 ? (profit / total) * 100 : null;
  return { cost, profit, margin };
}

/** Variação % contra o período anterior; null quando não há base. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Período anterior de mesma duração, colado no início do atual. */
export function previousPeriod(start: Date, end: Date) {
  const span = end.getTime() - start.getTime();
  return { start: new Date(start.getTime() - span), end: new Date(start.getTime()) };
}

/** Divide em N parcelas em centavos; a última absorve o resto. */
export function splitInstallments(total: number, n: number): number[] {
  const count = Math.max(1, Math.trunc(n));
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const parts = Array.from({ length: count }, () => base);
  parts[count - 1] += cents - base * count;
  return parts.map((c) => c / 100);
}

/** Soma meses prendendo o dia no fim do mês (31/01 + 1 mês = 28/02). */
export function addMonthsClamped(date: Date, months: number): Date {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

export type ScheduleInterval = "MENSAL" | "SEMANAL";

/** Vencimentos de recorrência/parcelas a partir da primeira data. */
export function scheduleDates(
  first: Date,
  count: number,
  interval: ScheduleInterval
): Date[] {
  const n = Math.max(1, Math.min(60, Math.trunc(count) || 1));
  return Array.from({ length: n }, (_, i) =>
    interval === "SEMANAL"
      ? new Date(first.getTime() + i * 7 * 86400000)
      : addMonthsClamped(first, i)
  );
}

/** IMEI só dígitos; vazio vira null. 14–16 dígitos (IMEI tem 15). */
export function normalizeImei(raw: string | null | undefined): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length < 14 || digits.length > 16) {
    throw new Error(
      `IMEI inválido: "${raw}" tem ${digits.length} dígitos (o IMEI tem 15). Confira ou deixe vazio.`
    );
  }
  return digits;
}

export const SALE_PAYMENT_METHODS = [
  "DINHEIRO",
  "PIX",
  "CREDITO",
  "DEBITO",
] as const;

export type SalePaymentInput = {
  method: string;
  amount: number;
  receivedAmount?: number | null;
};

export type SalePaymentNormalized = {
  method: string;
  amount: number;
  receivedAmount: number | null;
  changeAmount: number;
};

/**
 * Pagamento múltiplo: duas ou mais formas somando o total exato
 * (tolerância de 1 centavo de arredondamento). Troco só no dinheiro:
 * recebido maior que o valor aplicado em dinheiro vira troco; forma
 * que não é dinheiro nunca gera troco nem passa do total.
 */
export function validateSalePayments(
  payments: SalePaymentInput[],
  total: number
): SalePaymentNormalized[] {
  const rows = (payments || []).filter((p) => p && Number(p.amount) > 0);
  if (!rows.length) throw new Error("Informe ao menos uma forma de pagamento.");
  if (rows.length > 6) throw new Error("Formas de pagamento demais numa venda só.");
  const seen = new Set<string>();
  const normalized = rows.map((p) => {
    const method = String(p.method || "").toUpperCase();
    if (!(SALE_PAYMENT_METHODS as readonly string[]).includes(method)) {
      throw new Error("Forma de pagamento inválida.");
    }
    if (seen.has(method)) {
      throw new Error("Junte os valores da mesma forma numa linha só.");
    }
    seen.add(method);
    const amount = round2(Number(p.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Valor de pagamento inválido.");
    }
    let receivedAmount: number | null = null;
    let changeAmount = 0;
    if (method === "DINHEIRO" && p.receivedAmount != null && Number(p.receivedAmount) > 0) {
      receivedAmount = round2(Number(p.receivedAmount));
      if (receivedAmount + 0.009 < amount) {
        throw new Error("Dinheiro recebido menor que o valor em dinheiro da venda.");
      }
      changeAmount = round2(Math.max(0, receivedAmount - amount));
    } else if (method !== "DINHEIRO" && p.receivedAmount != null && Number(p.receivedAmount) > amount + 0.009) {
      throw new Error("Troco só existe no dinheiro.");
    }
    return { method, amount, receivedAmount, changeAmount };
  });
  const sum = round2(normalized.reduce((s, p) => s + p.amount, 0));
  if (Math.abs(sum - round2(total)) > 0.01) {
    const fmt = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;
    throw new Error(
      sum < total
        ? `Falta ${fmt(round2(total - sum))} para fechar o total de ${fmt(total)}.`
        : `Pagamento passa do total: ${fmt(sum)} para uma venda de ${fmt(total)}.`
    );
  }
  return normalized;
}
