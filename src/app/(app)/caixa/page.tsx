import { Button, Card, Field, Input, TableWrap, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { money, dateTime } from "@/lib/format";
import { cashMovement, closeCash, openCash } from "@/lib/actions/cash";
import { issueSaleNfce, issueSaleNfe } from "@/lib/actions/fiscal";
import { FiscalIssueButton } from "@/components/fiscal-issue-button";
import Link from "next/link";
import { hasCompletoPlan } from "@/lib/license";
import { paymentMethodLabel } from "@/lib/constants";
import { CASH_METHODS, cashSummary, parseCountedByMethod } from "@/lib/cash-summary";
import { currentUser } from "@/lib/actions/helpers";
import { returnSale } from "@/lib/actions/fase2";
import { canSeeFinance } from "@/lib/permissions";

// Caixa de gestão (protótipo aprovado 31/12/2026): histórico de caixas,
// dentro de cada um as vendas dele, abertura/fechamento com conferência
// por forma, sangria/suprimento só aqui, relatório imprimível.
// Venda em si é no PDV (/pdv).
export default async function CaixaPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; vendedor?: string }>;
}) {
  const { id, vendedor } = await searchParams;
  const me = await currentUser();
  const finance = canSeeFinance(me.role);
  const [registers, sellers, recentSales, allCustomers] = await Promise.all([
    prisma.cashRegister.findMany({
      orderBy: { openedAt: "desc" },
      take: 30,
      include: {
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
        sales: { include: { payments: { select: { method: true, amount: true } }, user: { select: { name: true } }, settledBy: { select: { name: true } } }, orderBy: { createdAt: "desc" } },
        movements: { include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sale.findMany({
      where: vendedor ? { userId: vendedor } : {},
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        user: { select: { name: true } },
        settledBy: { select: { name: true } },
        payments: { select: { method: true, amount: true } },
      },
    }),
    prisma.customer.findMany({ select: { id: true, name: true, document: true } }),
  ]);
  const customerName = new Map(allCustomers.map((c) => [c.id, c.name]));
  const customerDoc = new Map(allCustomers.map((c) => [c.id, c.document]));
  const open = registers.find((r) => r.status === "ABERTO") || null;
  const selected = registers.find((r) => r.id === id) || open || registers[0] || null;
  const selSummary = selected ? cashSummary(selected.openingAmount, selected.sales, selected.movements) : null;
  const counted = selected ? parseCountedByMethod(selected.countedByMethod) : {};
  const todaySales = open ? cashSummary(open.openingAmount, open.sales, open.movements).salesTotal : 0;

  const badge = (r: (typeof registers)[number]) => {
    if (r.status === "ABERTO") return <span className="rounded-full bg-ok/15 px-2.5 py-1 text-[11px] font-bold text-ok">Aberto</span>;
    const diff = Math.abs(r.difference || 0) >= 0.01;
    return diff
      ? <span className="rounded-full bg-warn/15 px-2.5 py-1 text-[11px] font-bold text-warn">Diferença {money(r.difference || 0)}</span>
      : <span className="rounded-full bg-ok/15 px-2.5 py-1 text-[11px] font-bold text-ok">Confere ✓</span>;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Caixa</h1>
          <p className="mt-1 text-sm text-muted">Histórico dos caixas, conferência e relatório — a gestão do dinheiro mora aqui, não no PDV.</p>
        </div>
        <div className="flex-1" />
        <Button href="/pdv" variant="outline">🛒 PDV</Button>
        {open ? (
          <a href="#sangria" className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white/5 px-4 py-2.5 text-sm font-semibold transition hover:border-brass/50">↓ Sangria</a>
        ) : null}
        {open ? (
          <a href="#sangria" className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white/5 px-4 py-2.5 text-sm font-semibold transition hover:border-brass/50">↑ Suprimento</a>
        ) : (
          <a href="#abrir-caixa" className="inline-flex items-center rounded-xl bg-gradient-to-br from-[#3d9bff] to-[#0d63d8] px-5 py-2.5 text-sm font-bold text-white shadow-[0_12px_28px_rgba(43,143,255,0.35)] transition hover:brightness-110">Abrir caixa</a>
        )}
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { icon: "💵", bg: "bg-ok/15", value: open ? money(todaySales) : "—", label: open ? `Caixa de hoje · aberto ${dateTime(open.openedAt)}` : "Nenhum caixa aberto" },
          { icon: "🧾", bg: "bg-brass/15", value: open ? String(cashSummary(open.openingAmount, open.sales, open.movements).salesCount) : "—", label: "Vendas hoje" },
          { icon: "⚡", bg: "bg-violet-500/20", value: open ? money(cashSummary(open.openingAmount, open.sales, open.movements).byMethod.PIX) : "—", label: "Pix hoje" },
          { icon: "💳", bg: "bg-warn/15", value: open ? money(cashSummary(open.openingAmount, open.sales, open.movements).byMethod.DEBITO + cashSummary(open.openingAmount, open.sales, open.movements).byMethod.CREDITO) : "—", label: "Cartões hoje" },
        ].map((c) => (
          <div key={c.label} className="rounded-[18px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4 shadow-[var(--card-shadow)]">
            <span className={`mb-2.5 grid h-10 w-10 place-items-center rounded-xl text-lg ${c.bg}`}>{c.icon}</span>
            <b className="tnum block text-2xl">{c.value}</b>
            <span className="text-xs text-muted">{c.label}</span>
          </div>
        ))}
      </div>

      {!open && (
        <Card className="max-w-[560px]" ><span id="abrir-caixa" />
          <p className="mb-3 text-sm font-semibold">Abrir caixa</p>
          <form action={openCash} className="flex flex-wrap items-end gap-2">
            <Field label="Valor inicial (dinheiro na gaveta)" className="min-w-44 flex-1">
              <Input name="openingAmount" type="number" step="0.01" defaultValue={0} required />
            </Field>
            <Field label="Observação" className="min-w-44 flex-1">
              <Input name="notes" placeholder="Turno da manhã…" />
            </Field>
            <Button type="submit">Abrir caixa</Button>
          </form>
        </Card>
      )}

      <Card pad={false}>
        <p className="px-5 pt-4 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Histórico de caixas</p>
        <TableWrap>
          <thead><tr><Th>Caixa</Th><Th>Abertura</Th><Th>Responsável</Th><Th>Fechamento</Th><Th>Vendas</Th><Th>Total</Th><Th>Situação</Th><Th> </Th></tr></thead>
          <tbody>
            {registers.length === 0 && <tr><Td className="text-muted">Nenhum caixa ainda.</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td></tr>}
            {registers.map((r) => {
              const s = cashSummary(r.openingAmount, r.sales, r.movements);
              return (
                <tr key={r.id} className={selected?.id === r.id ? "bg-[var(--hover)]" : ""}>
                  <Td className="font-semibold">{(() => { const d = new Date(r.openedAt); const hoje = new Date(); const ontem = new Date(Date.now() - 864e5); const dd = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); return d.toDateString() === hoje.toDateString() ? `Hoje · ${dd}` : d.toDateString() === ontem.toDateString() ? `Ontem · ${dd}` : dd; })()}</Td>
                  <Td>{dateTime(r.openedAt)}</Td>
                  <Td>{r.openedBy.name}</Td>
                  <Td>{r.closedAt ? dateTime(r.closedAt) : "—"}</Td>
                  <Td>{s.salesCount} vendas</Td>
                  <Td className="font-medium">{money(s.salesTotal)}</Td>
                  <Td>{badge(r)}</Td>
                  <Td><Link className="font-bold text-brass" href={`/caixa?id=${r.id}`} aria-label="Abrir caixa">›</Link></Td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      </Card>

      <p className="rounded-2xl border border-dashed border-brass/50 bg-brass/10 px-4 py-3.5 text-[13px] leading-relaxed text-ink/90">
        💡 Clica num caixa pra ver as vendas dele, conferir e imprimir o relatório. Sangria e suprimento ficam aqui — o PDV não mostra nada disso.
      </p>

      {selected && selSummary && (
        <Card pad={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="font-semibold">Caixa de {dateTime(selected.openedAt)} {badge(selected)}</p>
              <p className="text-xs text-muted">
                Aberto por {selected.openedBy.name} · fundo {money(selected.openingAmount)}
                {selected.closedAt ? ` · fechado ${dateTime(selected.closedAt)}${selected.closedBy ? ` por ${selected.closedBy.name}` : ""}` : ""}
                {selected.notes ? ` · ${selected.notes}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-xs text-muted">Relatório:</span>
              <a className="rounded-xl border border-line px-3 py-2 hover:border-brass/50" href={`/api/pdf/caixa/${selected.id}?format=a4`}>A4</a>
              <a className="rounded-xl border border-brass/60 px-3 py-2 font-semibold hover:border-brass" href={`/api/pdf/caixa/${selected.id}?format=80`}>Térmica 80mm</a>
              <a className="rounded-xl border border-line px-3 py-2 hover:border-brass/50" href={`/api/pdf/caixa/${selected.id}?format=58`}>58mm</a>
            </div>
          </div>

          <div className="grid gap-3 px-5 pb-4 sm:grid-cols-4">
            {CASH_METHODS.map((m) => (
              <div key={m} className="rounded-2xl border border-line bg-paper-2/60 p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{paymentMethodLabel(m)}</p>
                <p className="tnum mt-1 text-lg font-bold">{money(selSummary.byMethod[m])}</p>
                <p className="text-xs text-muted">esperado {money(selSummary.expected[m])}
                  {counted[m] ? ` · contado ${money(counted[m]!.counted)}` : ""}</p>
              </div>
            ))}
          </div>

          <TableWrap>
            <thead><tr><Th>Venda</Th><Th>Quando</Th><Th>Vendedor</Th><Th>Cliente</Th><Th>Forma</Th><Th>Status</Th><Th>Total</Th><Th>Nota fiscal</Th></tr></thead>
            <tbody>
              {selected.sales.length === 0 && <tr><Td className="text-muted">Nenhuma venda neste caixa.</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td></tr>}
              {selected.sales.map((sale) => (
                <tr key={sale.id}>
                  <Td className="font-medium">{sale.number}</Td>
                  <Td>{dateTime(sale.createdAt)}</Td>
                  <Td>{sale.user?.name || "não registrado"}{sale.settledBy ? <span className="block text-xs text-muted">baixa: {sale.settledBy.name}</span> : null}</Td>
                  <Td>{(sale.customerId && customerName.get(sale.customerId)) || "—"}</Td>
                  <Td>{sale.payments.length > 1 ? sale.payments.map((p) => `${paymentMethodLabel(p.method)} ${money(p.amount)}`).join(" + ") : paymentMethodLabel(sale.paymentMethod)}</Td>
                  <Td>{sale.status === "EM_ABERTO" ? "Em aberto" : sale.status === "DEVOLVIDA" ? `Devolvida${sale.returnReason ? `: ${sale.returnReason}` : ""}` : "Paga"}
                    {finance && sale.status !== "DEVOLVIDA" && (
                      <form action={returnSale.bind(null, sale.id)} className="mt-1 flex gap-1">
                        <input name="reason" required placeholder="motivo devolução" className="h-7 w-28 rounded-lg border border-line bg-paper-2/80 px-1 text-xs" />
                        <button type="submit" className="text-xs font-semibold text-danger hover:underline">Devolver</button>
                      </form>
                    )}
                  </Td>
                  <Td className="font-medium">{money(sale.total)}</Td>
                  <Td>
                    <div className="flex gap-1">
                      {hasCompletoPlan() ? (<>
                        <FiscalIssueButton label="NFC-e" action={issueSaleNfce.bind(null, sale.id)} customerName={sale.customerId ? customerName.get(sale.customerId) : undefined} customerDocument={sale.customerId ? customerDoc.get(sale.customerId) : undefined} />
                        <FiscalIssueButton label="NF-e" action={issueSaleNfe.bind(null, sale.id)} requireDocument customerName={sale.customerId ? customerName.get(sale.customerId) : undefined} customerDocument={sale.customerId ? customerDoc.get(sale.customerId) : undefined} />
                      </>) : <span className="text-xs text-muted" title="Emissão fiscal é recurso do plano Completo (R$ 79,90/mês)">Fiscal no Completo</span>}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>

          {selected.movements.length > 0 && (
            <div className="px-5 py-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Movimentos</p>
              <ul className="space-y-1 text-sm">
                {selected.movements.map((m) => (
                  <li key={m.id} className="flex flex-wrap gap-x-2">
                    <span className={m.type === "SANGRIA" ? "text-danger" : "text-ok"}>{m.type === "SANGRIA" ? "↓ Sangria" : "↑ Suprimento"}</span>
                    <span className="tnum font-semibold">{money(m.amount)}</span>
                    <span className="text-muted">{m.notes || ""} · {m.user?.name || ""} · {dateTime(m.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {selected.status === "ABERTO" && (
            finance ? (
              <div className="grid gap-3 px-5 pb-5 lg:grid-cols-2">
                <form id="sangria" action={cashMovement} className="space-y-2 rounded-2xl border border-line p-4">
                  <p className="text-sm font-semibold">Sangria / suprimento</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Tipo">
                      <select name="type" className="h-10 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none">
                        <option value="SANGRIA">Sangria (retirar)</option>
                        <option value="SUPRIMENTO">Suprimento (colocar)</option>
                      </select>
                    </Field>
                    <Field label="Valor (R$)"><Input name="amount" type="number" step="0.01" required className="max-w-32" /></Field>
                  </div>
                  <Field label="Motivo (obrigatório)"><Input name="notes" placeholder="Ex.: depósito no banco" required /></Field>
                  <Button type="submit" size="sm" variant="outline">Registrar movimento</Button>
                </form>

                <form action={closeCash} className="space-y-2 rounded-2xl border border-line p-4">
                  <p className="text-sm font-semibold">Fechar caixa e conferir</p>
                  <p className="text-xs text-muted">Informe o contado em cada forma. Diferença exige motivo.</p>
                  <div className="grid grid-cols-2 gap-2">
                    {CASH_METHODS.map((m) => (
                      <Field key={m} label={`${paymentMethodLabel(m)} contado (esperado ${money(selSummary.expected[m])})`}>
                        <Input name={`counted_${m}`} type="number" step="0.01" required defaultValue={selSummary.expected[m].toFixed(2)} />
                      </Field>
                    ))}
                  </div>
                  <Field label="Motivo / observação (obrigatório se houver diferença)">
                    <Input name="notes" placeholder="Ex.: faltou troco, conferido com…" />
                  </Field>
                  <Button type="submit" size="sm" variant="secondary">Confirmar fechamento</Button>
                </form>
              </div>
            ) : (
              <p className="px-5 pb-5 text-sm text-muted">Sangria, suprimento e fechamento são só para administrador/financeiro.</p>
            )
          )}
        </Card>
      )}

      <Card pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Vendas recentes — quem vendeu</p>
          <form method="get" className="flex items-center gap-2">
            <label className="text-xs text-muted" htmlFor="vendedor">Vendedor</label>
            <select id="vendedor" name="vendedor" defaultValue={vendedor || ""} className="h-9 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none">
              <option value="">Todos</option>
              {sellers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <Button size="sm" type="submit" variant="outline">Filtrar</Button>
          </form>
        </div>
        <TableWrap>
          <thead><tr><Th>Venda</Th><Th>Quando</Th><Th>Vendedor</Th><Th>Cliente</Th><Th>Forma</Th><Th>Total</Th></tr></thead>
          <tbody>
            {recentSales.length === 0 && <tr><Td className="text-muted">Nenhuma venda registrada.</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td></tr>}
            {recentSales.map((sale) => (
              <tr key={sale.id}>
                <Td className="font-medium">{sale.number}</Td>
                <Td>{dateTime(sale.createdAt)}</Td>
                <Td>{sale.user?.name || "não registrado"}{sale.settledBy ? <span className="block text-xs text-muted">baixa: {sale.settledBy.name}</span> : null}</Td>
                <Td>{(sale.customerId && customerName.get(sale.customerId)) || "—"}</Td>
                <Td>{sale.payments.length > 1 ? sale.payments.map((p) => `${paymentMethodLabel(p.method)} ${money(p.amount)}`).join(" + ") : paymentMethodLabel(sale.paymentMethod)}</Td>
                <Td className="font-medium">{money(sale.total)}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}
