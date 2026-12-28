// Testes da Fase 1 (comparativo): lucro/margem, pagamento múltiplo,
// parcelas/recorrência e IMEI. Funções puras, sem banco.
// Rodar: npx tsx scripts/test-fase1.ts
import assert from "node:assert";
import {
  profitOf,
  pctChange,
  previousPeriod,
  splitInstallments,
  scheduleDates,
  normalizeImei,
  validateSalePayments,
} from "../src/lib/metrics";

let n = 0;
function ok(name: string, fn: () => void) {
  fn();
  n++;
  console.log(`ok  ${name}`);
}

// 1. Lucro/margem da OS: total 500, peça interna custo 180, item com custo 20.
ok("lucro e margem da OS", () => {
  const r = profitOf(500, [
    { qty: 1, cost: 180, type: "PECA_INTERNA" },
    { qty: 2, cost: 10, type: "PECA" },
    { qty: 1, cost: 0, type: "SERVICO" },
  ]);
  assert.equal(r.cost, 200);
  assert.equal(r.profit, 300);
  assert.equal(r.margin, 60);
});
ok("margem sem total é null e prejuízo aparece", () => {
  assert.equal(profitOf(0, [{ qty: 1, cost: 50 }]).margin, null);
  assert.equal(profitOf(100, [{ qty: 1, cost: 130 }]).profit, -30);
});
ok("comparação de período", () => {
  assert.equal(pctChange(150, 100), 50);
  assert.equal(pctChange(50, 100), -50);
  assert.equal(pctChange(10, 0), null);
  const start = new Date("2026-12-27T00:00:00");
  const end = new Date("2026-12-27T12:00:00");
  const prev = previousPeriod(start, end);
  assert.equal(prev.end.getTime(), start.getTime());
  assert.equal(prev.start.getHours(), 12);
  assert.equal(prev.start.getDate(), 26);
});

// 2. Pagamento múltiplo.
ok("múltiplo soma o total e troco só no dinheiro", () => {
  const rows = validateSalePayments(
    [
      { method: "PIX", amount: 60 },
      { method: "DINHEIRO", amount: 40, receivedAmount: 100 },
    ],
    100
  );
  assert.equal(rows[1].changeAmount, 60);
  assert.equal(rows[0].changeAmount, 0);
});
ok("múltiplo recusado: falta, passa, forma repetida, troco fora do dinheiro", () => {
  assert.throws(() => validateSalePayments([{ method: "PIX", amount: 90 }], 100), /Falta/);
  assert.throws(() => validateSalePayments([{ method: "PIX", amount: 110 }], 100), /passa do total/);
  assert.throws(
    () =>
      validateSalePayments(
        [
          { method: "PIX", amount: 50 },
          { method: "PIX", amount: 50 },
        ],
        100
      ),
    /mesma forma/
  );
  assert.throws(
    () => validateSalePayments([{ method: "PIX", amount: 100, receivedAmount: 150 }], 100),
    /Troco só existe no dinheiro/
  );
  assert.throws(
    () => validateSalePayments([{ method: "DINHEIRO", amount: 100, receivedAmount: 50 }], 100),
    /menor/
  );
  assert.throws(() => validateSalePayments([], 100), /ao menos uma/);
});

// 3. Parcelas e recorrência.
ok("parcelas somam o total em centavos", () => {
  assert.deepEqual(splitInstallments(100, 3), [33.33, 33.33, 33.34]);
  assert.deepEqual(splitInstallments(90, 3), [30, 30, 30]);
});
ok("recorrência mensal prende o dia no fim do mês", () => {
  const dates = scheduleDates(new Date(2026, 0, 31), 3, "MENSAL");
  assert.equal(dates[1].getMonth(), 1);
  assert.equal(dates[1].getDate(), 28);
  assert.equal(dates[2].getDate(), 31);
});
ok("recorrência semanal anda de 7 em 7 dias", () => {
  const dates = scheduleDates(new Date(2026, 11, 27), 3, "SEMANAL");
  assert.equal((dates[2].getTime() - dates[0].getTime()) / 86400000, 14);
});

// 5. IMEI.
ok("IMEI normaliza e valida", () => {
  assert.equal(normalizeImei("35 123456 789012 3"), "351234567890123");
  assert.equal(normalizeImei(""), null);
  assert.equal(normalizeImei(null), null);
  assert.throws(() => normalizeImei("12345"), /IMEI inválido/);
});

console.log(`\n${n} testes da Fase 1 passaram.`);
