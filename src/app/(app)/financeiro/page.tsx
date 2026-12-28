import Link from "next/link";
import { Card, PageHeader, Stat, TableWrap, Td, Th, Badge, Button, Field, Input } from "@/components/ui";
import { FinanceEntryForm, QuickPaymentForm } from "@/components/forms/simple-forms";
import { prisma } from "@/lib/prisma";
import { money, dateOnly, dateTime } from "@/lib/format";
import { settlePayableFormAction, cancelPayableFormAction } from "@/lib/actions/finance";
import { settleOpenSale } from "@/lib/actions/cash";
import { guardArea } from "@/lib/actions/helpers";
import { periodMetrics, debtsData } from "@/lib/reports-data";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/constants";

// Financeiro completo: entradas do mês (pagamentos + PDV, mesma conta
// dos relatórios), contas a pagar/receber com recorrência, parcelas,
// baixa parcial/total, categorias e calendário do mês.
export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; erro?: string }>;
}) {
  await guardArea("/financeiro");
  const { mes, erro } = await searchParams;
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const calBase = /^\d{4}-\d{2}$/.test(mes || "")
    ? new Date(Number(mes!.slice(0, 4)), Number(mes!.slice(5, 7)) - 1, 1)
    : monthStart;
  const calEnd = new Date(calBase.getFullYear(), calBase.getMonth() + 1, 1);
  const calPrev = new Date(calBase.getFullYear(), calBase.getMonth() - 1, 1);
  const calNext = new Date(calBase.getFullYear(), calBase.getMonth() + 1, 1);
  const mesParam = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

  const [payments, entries, customers, suppliers, metrics, debts, openSales] =
    await Promise.all([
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
        where: { status: { not: "CANCELADO" } },
        orderBy: { dueDate: "asc" },
        include: {
          supplier: { select: { name: true } },
          customer: { select: { name: true } },
        },
      }),
      prisma.customer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.supplier.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      periodMetrics(monthStart, monthEnd),
      debtsData(),
      prisma.sale.findMany({
        where: { status: "EM_ABERTO" },
        orderBy: { createdAt: "asc" },
        include: { user: { select: { name: true } } },
      }),
    ]);
  const customerName = new Map(customers.map((c) => [c.id, c.name]));
  const openSalesTotal = openSales.reduce((s, x) => s + x.total, 0);
  const payables = entries.filter((e) => e.kind !== "RECEBER");
  const receivables = entries.filter((e) => e.kind === "RECEBER");
  const balanceOf = (e: (typeof entries)[number]) => Math.max(0, e.amount - e.paidAmount);
  const openPayTotal = payables
    .filter((e) => e.status === "ABERTO" || e.status === "PARCIAL")
    .reduce((s, e) => s + balanceOf(e), 0);
  const overdue = entries.filter(
    (e) => (e.status === "ABERTO" || e.status === "PARCIAL") && e.dueDate < now
  );
  const overdueTotal = overdue.reduce((s, e) => s + balanceOf(e), 0);

  // Calendário: soma a pagar/receber em aberto por dia do mês.
  const daysInMonth = new Date(calBase.getFullYear(), calBase.getMonth() + 1, 0).getDate();
  const firstWeekday = (calBase.getDay() + 6) % 7; // segunda = 0
  const byDay = new Map<number, { pagar: number; receber: number }>();
  for (const e of entries) {
    if (e.dueDate < calBase || e.dueDate >= calEnd) continue;
    if (e.status !== "ABERTO" && e.status !== "PARCIAL") continue;
    const day = e.dueDate.getDate();
    const cur = byDay.get(day) || { pagar: 0, receber: 0 };
    if (e.kind === "RECEBER") cur.receber += balanceOf(e);
    else cur.pagar += balanceOf(e);
    byDay.set(day, cur);
  }
  const calLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(calBase);

  const entryRow = (e: (typeof entries)[number]) => {
    const balance = balanceOf(e);
    const late = (e.status === "ABERTO" || e.status === "PARCIAL") && e.dueDate < now;
    return (
      <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="font-medium">
            {e.description}
            {e.recurrence && (
              <span className="ml-2 rounded-full bg-brass/15 px-2 py-0.5 text-[10px] font-bold text-brass">
                {e.recurrence === "SEMANAL" ? "semanal" : "mensal"}
              </span>
            )}
            {e.category && (
              <span className="ml-2 rounded-full bg-paper-2 px-2 py-0.5 text-[10px] font-semibold text-muted">
                {e.category}
              </span>
            )}
          </p>
          <p className={`text-xs ${late ? "font-semibold text-danger" : "text-muted"}`}>
            {e.supplier?.name || e.customer?.name || "—"} · vence {dateOnly(e.dueDate)}
            {late ? " · vencida" : ""}
            {e.paidAmount > 0 && e.status !== "PAGO"
              ? ` · já baixado ${money(e.paidAmount)} de ${money(e.amount)}`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={e.status === "PAGO" ? "emerald" : e.status === "PARCIAL" ? "sky" : "amber"}>
            {e.status === "PARCIAL" ? "parcial" : e.status.toLowerCase()}
          </Badge>
          <span className="tnum font-semibold">{money(balance > 0 ? balance : e.amount)}</span>
          {e.status !== "PAGO" && (
            <form action={settlePayableFormAction.bind(null, e.id)} className="flex items-end gap-1">
              <Field label="Baixar (R$)">
                <Input
                  name="amount"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={balance.toFixed(2)}
                  className="h-9 w-28"
                />
              </Field>
              <select
                name="method"
                defaultValue="PIX"
                aria-label="Forma"
                className="h-9 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none"
              >
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <Button size="sm" type="submit">
                Baixar
              </Button>
            </form>
          )}
          {e.status !== "PAGO" && e.paidAmount === 0 && (
            <form action={cancelPayableFormAction.bind(null, e.id)}>
              <button className="text-xs text-muted hover:text-danger hover:underline">
                cancelar
              </button>
            </form>
          )}
        </div>
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        kicker="Caixa"
        title="Financeiro"
        subtitle="Entradas, contas a pagar e a receber — com recorrência, parcelas e baixa parcial."
      />
      {erro && (
        <p className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-200">
          {erro}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Entradas no mês"
          value={money(metrics.revenue)}
          hint={`OS/avulso ${money(metrics.paymentsTotal)} · PDV ${money(metrics.salesTotal)}`}
          tone="ok"
        />
        <Stat
          label="A receber (tudo)"
          value={money(debts.total)}
          hint={`OS ${money(debts.osDebts.reduce((s, x) => s + x.balance, 0))} · caixa ${money(openSalesTotal)} · manual ${money(debts.receivableDebts.reduce((s, x) => s + x.balance, 0))}`}
          tone="warn"
        />
        <Stat label="Contas a pagar em aberto" value={money(openPayTotal)} tone="danger" />
        <Stat
          label="Vencidas"
          value={money(overdueTotal)}
          hint={`${overdue.length} lançamento(s) vencido(s)`}
          tone={overdue.length ? "danger" : "ok"}
        />
      </div>

      <Card className="mt-4">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Novo lançamento — pagar ou receber, único, recorrente ou parcelado
        </p>
        <FinanceEntryForm suppliers={suppliers} customers={customers} />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Calendário financeiro · {calLabel}
            </p>
            <span className="flex gap-2 text-xs font-semibold">
              <Link href={`/financeiro?mes=${mesParam(calPrev)}`} className="text-brass hover:underline">
                ← anterior
              </Link>
              <Link href={`/financeiro?mes=${mesParam(calNext)}`} className="text-brass hover:underline">
                próximo →
              </Link>
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-muted">
            {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <span key={`vazio-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const sums = byDay.get(day);
              const isToday =
                calBase.getFullYear() === now.getFullYear() &&
                calBase.getMonth() === now.getMonth() &&
                day === now.getDate();
              return (
                <div
                  key={day}
                  className={`min-h-14 rounded-xl border p-1 text-left ${
                    isToday ? "border-brass bg-brass/10" : "border-line/60 bg-paper-2/40"
                  }`}
                >
                  <p className="text-[11px] font-bold">{day}</p>
                  {sums?.pagar ? (
                    <p className="tnum truncate text-[10px] font-semibold text-danger">
                      −{money(sums.pagar)}
                    </p>
                  ) : null}
                  {sums?.receber ? (
                    <p className="tnum truncate text-[10px] font-semibold text-ok">
                      +{money(sums.receber)}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">
            Vermelho = a pagar em aberto no dia · verde = a receber em aberto.
          </p>
        </Card>
        <div className="space-y-4">
          <Card>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Mix de recebimento (mês, com PDV)
            </p>
            <ul className="space-y-1 text-sm">
              {Object.entries(metrics.byMethod).map(([k, v]) => (
                <li key={k} className="flex justify-between">
                  <span>{paymentMethodLabel(k)}</span>
                  <span className="tnum font-medium">{money(v)}</span>
                </li>
              ))}
              {Object.keys(metrics.byMethod).length === 0 && (
                <li className="text-muted">Sem lançamentos no mês.</li>
              )}
            </ul>
          </Card>
          <Card>
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Entrada avulsa
            </p>
            <QuickPaymentForm customers={customers} />
          </Card>
        </div>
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
                  <p className="text-xs text-muted">
                    {dateTime(s.createdAt)} · vendido por {s.user?.name || "não registrado"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="tnum font-semibold">{money(s.total)}</span>
                  <form action={settleOpenSale.bind(null, s.id)} className="flex items-center gap-2">
                    <select
                      name="method"
                      defaultValue="DINHEIRO"
                      aria-label="Forma de recebimento"
                      className="h-9 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none"
                    >
                      <option value="DINHEIRO">Dinheiro</option>
                      <option value="PIX">PIX</option>
                      <option value="DEBITO">Débito</option>
                      <option value="CREDITO">Crédito</option>
                    </select>
                    <Button size="sm" type="submit">
                      Dar baixa
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
        <Card>
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Contas a pagar
          </p>
          {payables.length === 0 ? (
            <p className="py-3 text-sm text-muted">Nenhuma conta a pagar lançada.</p>
          ) : (
            <ul className="divide-y divide-line/60 text-sm">{payables.map(entryRow)}</ul>
          )}
        </Card>
        <Card>
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            Contas a receber (manual)
          </p>
          <p className="mb-1 text-xs text-muted">
            Saldo de OS e venda em aberto aparecem no total “A receber” e nos Relatórios.
          </p>
          {receivables.length === 0 ? (
            <p className="py-3 text-sm text-muted">Nenhum recebível manual lançado.</p>
          ) : (
            <ul className="divide-y divide-line/60 text-sm">{receivables.map(entryRow)}</ul>
          )}
        </Card>
      </div>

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
                <Td>{paymentMethodLabel(p.method)}</Td>
                <Td>{p.user?.name || "—"}</Td>
                <Td className="tnum font-medium">{money(p.amount)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}
