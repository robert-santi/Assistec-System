import Link from "next/link";
import { Card, PageHeader, Stat, TableWrap, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { money, dateOnly, waLink } from "@/lib/format";
import { OS_STATUS, paymentMethodLabel, type OsStatus } from "@/lib/constants";
import { guardArea } from "@/lib/actions/helpers";
import { getBranchProfile } from "@/lib/branch-server";
import { branchStatusLabel } from "@/lib/branch";

import { periodWithComparison, debtsData, benchData } from "@/lib/reports-data";

// Relatórios-pergunta: cada seção responde uma pergunta do dono, com
// período escolhido e números calculados dos dados (mesma definição
// do Início do dia e do Financeiro). Nada de número inventado.
const PERIODS = [
  { id: "hoje", label: "Hoje" },
  { id: "7", label: "7 dias" },
  { id: "30", label: "30 dias" },
  { id: "mes", label: "Este mês" },
  { id: "mes-anterior", label: "Mês anterior" },
] as const;

function periodRange(id: string) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (id) {
    case "7":
      return { start: new Date(today.getTime() - 6 * 86400000), end: now, label: "últimos 7 dias" };
    case "30":
      return { start: new Date(today.getTime() - 29 * 86400000), end: now, label: "últimos 30 dias" };
    case "mes":
      return {
        start: new Date(now.getFullYear(), now.getMonth(), 1),
        end: now,
        label: "este mês",
      };
    case "mes-anterior":
      return {
        start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        end: new Date(now.getFullYear(), now.getMonth(), 1),
        label: "mês anterior",
      };
    default:
      return { start: today, end: now, label: "hoje" };
  }
}

const pctLabel = (v: number | null) =>
  v === null ? "sem base no período anterior" : `${v >= 0 ? "+" : ""}${v.toFixed(0)}% vs período anterior`;

export default async function RelatoriosPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  await guardArea("/relatorios");
  const profile = await getBranchProfile();
  const { periodo } = await searchParams;
  const periodId = PERIODS.some((p) => p.id === periodo) ? periodo! : "mes";
  const { start, end, label } = periodRange(periodId);

  const [{ current, previous, change }, debts, bench, topServices, salesByUser, stock] =
    await Promise.all([
      periodWithComparison(start, end),
      debtsData(),
      benchData(start, end),
      prisma.workOrderItem.groupBy({
        by: ["description"],
        where: {
          type: "SERVICO",
          workOrder: { createdAt: { gte: start, lt: end }, status: { not: "CANCELADA" } },
        },
        _count: true,
        _sum: { unitPrice: true },
        orderBy: { _count: { description: "desc" } },
        take: 8,
      }),
      prisma.sale.groupBy({
        by: ["userId"],
        where: {
          status: "PAGA",
          OR: [
            { settledAt: { gte: start, lt: end } },
            { settledAt: null, createdAt: { gte: start, lt: end } },
          ],
        },
        _count: true,
        _sum: { total: true },
        orderBy: { _sum: { total: "desc" } },
      }),
      prisma.product.findMany({
        where: { active: true },
        select: { stock: true, costPrice: true, salePrice: true, minStock: true, category: true },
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
  const stockCost = stock.reduce((s, p) => s + p.stock * p.costPrice, 0);
  const stockSale = stock.reduce((s, p) => s + p.stock * p.salePrice, 0);
  const lowStock = stock.filter((p) => p.stock <= p.minStock).length;
  const aparelhos = stock.filter((p) => p.category === "APARELHO").length;

  const question = (title: string, sub: string) => (
    <div className="mb-3">
      <h2 className="display text-xl text-ink">{title}</h2>
      <p className="text-xs text-muted">{sub}</p>
    </div>
  );

  return (
    <div>
      <PageHeader
        kicker="Gestão"
        title="Relatórios"
        subtitle="Respostas diretas para as perguntas do dono, calculadas dos seus dados."
      />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Período">
        {PERIODS.map((p) => (
          <Link
            key={p.id}
            href={`/relatorios?periodo=${p.id}`}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
              periodId === p.id
                ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white"
                : "border border-line bg-card/70 text-ink hover:border-brass/40"
            }`}
          >
            {p.label}
          </Link>
        ))}
        <span className="self-center text-xs text-muted">
          {dateOnly(start)} até {dateOnly(end)} · comparação com o período anterior de mesma duração
        </span>
      </div>

      {/* Quanto faturei? */}
      <section className="mb-6">
        {question("Quanto faturei?", `Recebido em ${label}: pagamentos de ${profile.osSingular.toLowerCase()}/avulso + vendas do PDV pagas.`)}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Faturamento recebido" value={money(current.revenue)} hint={pctLabel(change.revenue)} tone="brass" />
          <Stat label="Período anterior" value={money(previous.revenue)} />
          <Stat
            label="Ticket médio"
            value={money(current.ticket)}
            hint={`${current.transactions} recebimento(s) · ${pctLabel(change.ticket)}`}
          />
          <Stat
            label="De onde veio"
            value={money(current.salesTotal)}
            hint={`PDV · ${profile.osSingular}/avulso ${money(current.paymentsTotal)}`}
            tone="ok"
          />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card pad={false}>
            <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Por forma de pagamento
            </div>
            <TableWrap>
              <thead>
                <tr>
                  <Th>Forma</Th>
                  <Th>Valor</Th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(current.byMethod).length === 0 && (
                  <tr>
                    <Td className="text-muted">Nada recebido no período.</Td>
                    <Td>—</Td>
                  </tr>
                )}
                {Object.entries(current.byMethod)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => (
                    <tr key={k}>
                      <Td>{paymentMethodLabel(k)}</Td>
                      <Td className="tnum font-medium">{money(v)}</Td>
                    </tr>
                  ))}
              </tbody>
            </TableWrap>
          </Card>
          <Card pad={false}>
            <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Vendas do PDV por vendedor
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
                    <Td className="text-muted">Nenhuma venda paga no período.</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                  </tr>
                )}
                {salesByUser.map((x) => (
                  <tr key={x.userId}>
                    <Td className="font-medium">{sellerNames.get(x.userId) || "não registrado"}</Td>
                    <Td>{x._count}</Td>
                    <Td className="tnum">{money(x._sum.total || 0)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      </section>

      {/* Qual meu lucro? */}
      <section className="mb-6">
        {question(
          "Qual meu lucro?",
          `Lucro bruto = ${profile.osLabel.toLowerCase()} concluídos/entregues + vendas pagas, menos custo de material/produto. Resultado tira as contas pagas no período (não é DRE contábil).`
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label="Lucro bruto"
            value={money(current.grossProfit)}
            hint={`${current.margin === null ? "sem margem" : `margem ${current.margin.toFixed(0)}%`} · ${pctLabel(change.grossProfit)}`}
            tone={current.grossProfit >= 0 ? "ok" : "danger"}
          />
          <Stat
            label={`Lucro — ${profile.osLabel.toLowerCase()}`}
            value={money(current.os.profit)}
            hint={`${current.os.count} concluído(s) · custo ${money(current.os.cost)}`}
          />
          <Stat
            label="Lucro das vendas"
            value={money(current.sales.profit)}
            hint={`${current.sales.count} venda(s) paga(s) · custo ${money(current.sales.cost)}`}
          />
          <Stat
            label="Resultado após contas pagas"
            value={money(current.result)}
            hint={`contas pagas no período: ${money(current.expenses)}`}
            tone={current.result >= 0 ? "ok" : "danger"}
          />
        </div>
      </section>

      {/* Quem deve? */}
      <section className="mb-6">
        {question("Quem deve?", `Saldo de ${profile.osLabel.toLowerCase()}, venda em aberto no caixa e recebível manual — o mesmo total do Financeiro.`)}
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Total a receber" value={money(debts.total)} tone="warn" />
          <Stat
            label={`Saldo — ${profile.osLabel.toLowerCase()}`}
            value={money(debts.osDebts.reduce((s, x) => s + x.balance, 0))}
            hint={`${debts.osDebts.length} com saldo`}
          />
          <Stat
            label="Caixa + manual"
            value={money(
              debts.openSales.reduce((s, x) => s + x.total, 0) +
                debts.receivableDebts.reduce((s, x) => s + x.balance, 0)
            )}
            hint={`${debts.openSales.length} venda(s) em aberto · ${debts.receivableDebts.length} recebível(is)`}
          />
        </div>
        <Card pad={false} className="mt-4">
          <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Maiores saldos — {profile.osLabel.toLowerCase()}
          </div>
          <TableWrap>
            <thead>
              <tr>
                <Th>{profile.osSingular}</Th>
                <Th>{profile.customerSingular}</Th>
                <Th>Total</Th>
                <Th>Pago</Th>
                <Th>Saldo</Th>
                <Th>Cobrar</Th>
              </tr>
            </thead>
            <tbody>
              {debts.osDebts.length === 0 && (
                <tr>
                  <Td className="text-muted">Nenhum saldo. 🎉</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                </tr>
              )}
              {[...debts.osDebts]
                .sort((a, b) => b.balance - a.balance)
                .slice(0, 15)
                .map((os) => {
                  const wa = waLink(
                    os.customer.whatsapp || os.customer.phone,
                    `Olá ${os.customer.name.split(" ")[0]}, sobre a ${os.number}: saldo de ${money(os.balance)}.`
                  );
                  return (
                    <tr key={os.id}>
                      <Td>
                        <Link href={`/os/${os.id}`} className="font-medium text-brass hover:underline">
                          {os.number}
                        </Link>
                      </Td>
                      <Td>{os.customer.name}</Td>
                      <Td className="tnum">{money(os.total)}</Td>
                      <Td className="tnum">{money(os.paid)}</Td>
                      <Td className="tnum font-bold">{money(os.balance)}</Td>
                      <Td>
                        {wa ? (
                          <a href={wa} target="_blank" rel="noreferrer" className="text-xs font-semibold text-ok hover:underline">
                            WhatsApp
                          </a>
                        ) : (
                          "—"
                        )}
                      </Td>
                    </tr>
                  );
                })}
            </tbody>
          </TableWrap>
        </Card>
      </section>

      {/* Como está a bancada? */}
      <section className="mb-6">
        {question(
          profile.id === "ASSISTENCIA" ? "Como está a bancada?" : `Como estão os ${profile.osLabel.toLowerCase()}?`,
          `${profile.osLabel} por status agora, produção por ${profile.technicianLabel.toLowerCase()} em ${label} e tempo médio (início → conclusão).`
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat
            label="Tempo médio de reparo"
            value={bench.avgHours === null ? "—" : `${bench.avgHours.toFixed(1)} h`}
            hint={`${bench.finishedCount} concluído(s) no período`}
          />
          <Stat
            label="Prontas para retirada"
            value={String(bench.byStatus.find((s) => s.status === "PRONTA")?._count || 0)}
          />
          <Stat
            label="Aguardando peça"
            value={String(bench.byStatus.find((s) => s.status === "AGUARDANDO_PECA")?._count || 0)}
            tone="warn"
          />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card pad={false}>
            <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              {profile.osLabel} por {profile.technicianLabel.toLowerCase()} ({label})
            </div>
            <TableWrap>
              <thead>
                <tr>
                  <Th>{profile.technicianLabel}</Th>
                  <Th>Abertas</Th>
                  <Th>Concluídas</Th>
                  <Th>Tempo médio</Th>
                  <Th>Valor</Th>
                  <Th>Lucro</Th>
                </tr>
              </thead>
              <tbody>
                {bench.byTech.length === 0 && (
                  <tr>
                    <Td className="text-muted">Ninguém com {profile.osSingular.toLowerCase()}.</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                  </tr>
                )}
                {bench.byTech.map((t) => (
                  <tr key={t.id}>
                    <Td className="font-medium">
                      {t.name}
                      {t.commissionPercent > 0 && (
                        <span className="block text-xs text-muted">comissão {t.commissionPercent}%</span>
                      )}
                    </Td>
                    <Td>{t.open}</Td>
                    <Td>{t.finished}</Td>
                    <Td>{t.avgHours === null ? "—" : `${t.avgHours.toFixed(1)} h`}</Td>
                    <Td className="tnum">{money(t.total)}</Td>
                    <Td className="tnum">{money(t.profit)}</Td>
                  </tr>
                ))}
                {bench.unassignedFinished > 0 && (
                  <tr>
                    <Td className="text-muted">Sem {profile.technicianLabel.toLowerCase()}</Td>
                    <Td>—</Td>
                    <Td>{bench.unassignedFinished}</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                    <Td>—</Td>
                  </tr>
                )}
              </tbody>
            </TableWrap>
          </Card>
          <div className="space-y-4">
            <Card pad={false}>
              <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                {profile.osLabel} por status (agora)
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Status</Th>
                    <Th>Qtd</Th>
                  </tr>
                </thead>
                <tbody>
                  {bench.byStatus.map((s) => (
                    <tr key={s.status}>
                      <Td>{branchStatusLabel(profile, s.status)}</Td>
                      <Td>{s._count}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
            <Card pad={false}>
              <div className="px-5 py-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                Serviços mais feitos ({label})
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Serviço</Th>
                    <Th>Qtd</Th>
                  </tr>
                </thead>
                <tbody>
                  {topServices.length === 0 && (
                    <tr>
                      <Td className="text-muted">Nenhum serviço no período.</Td>
                      <Td>—</Td>
                    </tr>
                  )}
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
        </div>
      </section>

      {/* Estoque */}
      <section>
        {question("Como está o estoque?", "Valor parado em prateleira e itens abaixo do mínimo.")}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Custo em prateleira" value={money(stockCost)} tone="brass" />
          <Stat label="Potencial de venda" value={money(stockSale)} tone="ok" />
          <Stat label="Estoque baixo" value={String(lowStock)} tone={lowStock ? "danger" : "ok"} />
          {profile.features.imei && <Stat label="Aparelhos (mercadoria)" value={String(aparelhos)} hint="cadastros na categoria Aparelho" />}
        </div>
      </section>
    </div>
  );
}
