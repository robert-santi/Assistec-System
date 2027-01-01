// Resumo/conferência de um caixa (Caixa + PDV novo, 31/12/2026).
// Esperado por forma: vendas pagas (linha de pagamento múltiplo manda;
// venda antiga sem linhas vale pela forma gravada) + fundo/suprimento
// - sangria só no dinheiro (movimento de gaveta).
export const CASH_METHODS = ["DINHEIRO", "PIX", "DEBITO", "CREDITO"] as const;
export type CashMethod = (typeof CASH_METHODS)[number];

export type CashSaleLike = {
  total: number;
  status: string;
  paymentMethod: string;
  payments: { method: string; amount: number }[];
};
export type CashMovementLike = { type: string; amount: number };

const round2 = (v: number) => Math.round(v * 100) / 100;

export function cashSummary(
  openingAmount: number,
  sales: CashSaleLike[],
  movements: CashMovementLike[]
) {
  const paid = sales.filter((s) => s.status === "PAGA");
  const byMethod: Record<CashMethod, number> = {
    DINHEIRO: 0, PIX: 0, DEBITO: 0, CREDITO: 0,
  };
  for (const sale of paid) {
    if (sale.payments.length) {
      for (const p of sale.payments) {
        if ((CASH_METHODS as readonly string[]).includes(p.method)) {
          byMethod[p.method as CashMethod] += p.amount;
        }
      }
    } else if ((CASH_METHODS as readonly string[]).includes(sale.paymentMethod)) {
      byMethod[sale.paymentMethod as CashMethod] += sale.total;
    }
  }
  const sangria = movements.filter((m) => m.type === "SANGRIA").reduce((s, m) => s + m.amount, 0);
  const suprimento = movements.filter((m) => m.type === "SUPRIMENTO").reduce((s, m) => s + m.amount, 0);
  const expected: Record<CashMethod, number> = {
    ...byMethod,
    DINHEIRO: openingAmount + byMethod.DINHEIRO + suprimento - sangria,
  };
  for (const m of CASH_METHODS) {
    byMethod[m] = round2(byMethod[m]);
    expected[m] = round2(expected[m]);
  }
  return {
    salesTotal: round2(paid.reduce((s, x) => s + x.total, 0)),
    salesCount: paid.length,
    byMethod,
    expected,
    sangria: round2(sangria),
    suprimento: round2(suprimento),
  };
}

export type CountedByMethod = Partial<Record<CashMethod, { counted: number; expected: number }>>;

export function parseCountedByMethod(raw: string | null | undefined): CountedByMethod {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as CountedByMethod;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Alguma forma com diferença de 1 centavo ou mais? */
export function hasDifference(counted: CountedByMethod): boolean {
  return CASH_METHODS.some((m) => {
    const row = counted[m];
    return row != null && Math.abs(round2(row.counted - row.expected)) >= 0.01;
  });
}
