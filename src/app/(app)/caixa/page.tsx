import { Button, Card, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { CaixaPos, CaixaExtras } from "@/components/caixa-pos";
import { prisma } from "@/lib/prisma";
import { money, dateTime } from "@/lib/format";
import { openCash } from "@/lib/actions/cash";
import { issueSaleNfce, issueSaleNfe } from "@/lib/actions/fiscal";
import { FiscalIssueButton } from "@/components/fiscal-issue-button";
import { Field, Input } from "@/components/ui";
import Link from "next/link";
import { hasCompletoPlan } from "@/lib/license";
import { paymentMethodLabel } from "@/lib/constants";

export default async function CaixaPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; vendedor?: string }>;
}) {
  const { tab, vendedor } = await searchParams;
  const [open, history, products, settings, customers, sellers, recentSales, allCustomers] = await Promise.all([
    prisma.cashRegister.findFirst({
      where: { status: "ABERTO" },
      include: {
        sales: { include: { payments: { select: { method: true, amount: true } } } },
        movements: true,
        openedBy: { select: { name: true } },
      },
    }),
    prisma.cashRegister.findMany({
      where: { status: "FECHADO" },
      orderBy: { openedAt: "desc" },
      take: 20,
      include: { openedBy: { select: { name: true } }, sales: true },
    }),
    prisma.product.findMany({
      where: { active: true },
      select: { id: true, sku: true, barcode: true, name: true, salePrice: true, stock: true, category: true, imei1: true, imei2: true, batteryHealth: true, deviceCondition: true },
      orderBy: { name: "asc" },
    }),
    prisma.settings.findUnique({ where: { id: "main" } }),
    prisma.customer.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    // Auditoria: quem vendeu. Filtro por vendedor no histórico.
    prisma.user.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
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

  const salesTotal = open?.sales.reduce((s, x) => s + x.total, 0) || 0;
  const cashSales =
    open?.sales.reduce((sum, sale) => {
      if (sale.payments.length) {
        return sum + sale.payments.filter((p) => p.method === "DINHEIRO").reduce((a, p) => a + p.amount, 0);
      }
      return sum + (sale.paymentMethod === "DINHEIRO" ? sale.total : 0);
    }, 0) || 0;
  const sangria = open?.movements.filter((m) => m.type === "SANGRIA").reduce((s, x) => s + x.amount, 0) || 0;
  const suprimento = open?.movements.filter((m) => m.type === "SUPRIMENTO").reduce((s, x) => s + x.amount, 0) || 0;
  const cashExpected = (open?.openingAmount || 0) + cashSales + suprimento - sangria;

  return (
    <div>
      <PageHeader
        kicker="PDV"
        title="Caixa"
        subtitle="Venda no estilo mercado: produtos à direita, conta à esquerda, pagar em verde."
        actions={
          <div className="flex gap-2">
            <Button href="/" variant="outline" size="sm">
              Início
            </Button>
            <Button href="/caixa?tab=historico" variant={tab === "historico" ? "primary" : "outline"} size="sm">
              Histórico
            </Button>
          </div>
        }
      />

      {tab === "historico" ? (
        <div className="space-y-4">
        <Card pad={false}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Vendas recentes — quem vendeu
            </p>
            <form method="get" className="flex items-center gap-2">
              <input type="hidden" name="tab" value="historico" />
              <label className="text-xs text-muted" htmlFor="vendedor">Vendedor</label>
              <select
                id="vendedor"
                name="vendedor"
                defaultValue={vendedor || ""}
                className="h-9 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none"
              >
                <option value="">Todos</option>
                {sellers.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
              <Button size="sm" type="submit" variant="outline">Filtrar</Button>
            </form>
          </div>
          <TableWrap>
            <thead>
              <tr>
                <Th>Venda</Th>
                <Th>Quando</Th>
                <Th>Vendedor</Th>
                <Th>Cliente</Th>
                <Th>Forma</Th>
                <Th>Status</Th>
                <Th>Total</Th><Th>Nota fiscal</Th>
              </tr>
            </thead>
            <tbody>
              {recentSales.length === 0 && (
                <tr>
                  <Td className="text-muted">Nenhuma venda registrada.</Td>
                  <Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td><Td>—</Td>
                </tr>
              )}
              {recentSales.map((sale) => (
                <tr key={sale.id}>
                  <Td className="font-medium">{sale.number}</Td>
                  <Td>{dateTime(sale.createdAt)}</Td>
                  <Td>{sale.user?.name || "não registrado"}{sale.settledBy ? <span className="block text-xs text-muted">baixa: {sale.settledBy.name}</span> : null}</Td>
                  <Td>{(sale.customerId && customerName.get(sale.customerId)) || "—"}</Td>
                  <Td>{sale.payments.length > 1
                        ? sale.payments.map((p) => `${paymentMethodLabel(p.method)} ${money(p.amount)}`).join(" + ")
                        : paymentMethodLabel(sale.paymentMethod)}</Td>
                  <Td>{sale.status === "EM_ABERTO" ? "Em aberto" : "Paga"}</Td>
                  <Td className="font-medium">{money(sale.total)}</Td>
                  <Td>
                    <div className="flex gap-1">
                      {hasCompletoPlan() ? (
                        <>
                      <FiscalIssueButton
                        label="NFC-e"
                        action={issueSaleNfce.bind(null, sale.id)}
                        customerName={sale.customerId ? customerName.get(sale.customerId) : undefined}
                        customerDocument={sale.customerId ? customerDoc.get(sale.customerId) : undefined}
                      />
                      <FiscalIssueButton
                        label="NF-e"
                        action={issueSaleNfe.bind(null, sale.id)}
                        requireDocument
                        customerName={sale.customerId ? customerName.get(sale.customerId) : undefined}
                        customerDocument={sale.customerId ? customerDoc.get(sale.customerId) : undefined}
                      />
                        </>
                      ) : (
                        <span className="text-xs text-muted" title="Emissão fiscal é recurso do plano Completo (R$ 79,90/mês)">
                          Fiscal no Completo
                        </span>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        <Card pad={false}>
          <TableWrap>
            <thead>
              <tr>
                <Th>Abertura</Th>
                <Th>Operador</Th>
                <Th>Vendas</Th>
                <Th>Esperado</Th>
                <Th>Contado</Th>
                <Th>Diferença</Th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr>
                  <Td className="text-muted">Nenhum fechamento ainda.</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                  <Td>—</Td>
                </tr>
              )}
              {history.map((h) => (
                <tr key={h.id}>
                  <Td>{dateTime(h.openedAt)}</Td>
                  <Td>{h.openedBy.name}</Td>
                  <Td>{money(h.sales.reduce((s, x) => s + x.total, 0))}</Td>
                  <Td>{money(h.expectedAmount || 0)}</Td>
                  <Td>{money(h.countedAmount || 0)}</Td>
                  <Td className={(h.difference || 0) < 0 ? "text-danger" : ""}>{money(h.difference || 0)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        </div>
      ) : !open ? (
        <div className="flex min-h-[calc(100dvh-16rem)] items-center justify-center">
          <Card className="w-full max-w-[480px]">
            <p className="mb-4 text-sm text-muted">Não há caixa aberto. Informe o fundo de troco para começar as vendas.</p>
            <form action={openCash} className="space-y-3">
              <Field label="Valor de abertura (dinheiro na gaveta)">
                <Input name="openingAmount" type="number" step="0.01" defaultValue={0} required />
              </Field>
              <Field label="Observação">
                <Input name="notes" placeholder="Turno da tarde…" />
              </Field>
              <Button type="submit">Abrir caixa</Button>
            </form>
          </Card>
        </div>
      ) : (
        <div className="flex flex-col gap-3 lg:h-[calc(100dvh-13rem)]">
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>
              Aberto {open.openedBy.name} · fundo {money(open.openingAmount)}
            </span>
            <span>
              Vendas <strong className="text-ink">{money(salesTotal)}</strong>
            </span>
            <span>
              Dinheiro <strong className="text-ink">{money(cashSales)}</strong>
            </span>
            <span>
              Suprimento <strong className="text-ink">{money(suprimento)}</strong>
            </span>
            <span>
              Sangria <strong className="text-ink">{money(sangria)}</strong>
            </span>
            <span>
              Esperado na gaveta <strong className="text-brass">{money(cashExpected)}</strong>
            </span>
            <Link href="/caixa?tab=historico" className="text-brass underline">
              ver histórico
            </Link>
          </div>
          <div className="min-h-0 lg:flex-1">
            <CaixaPos
              products={products}
              customers={customers}
              pixKey={settings?.pixKey || ""}
            />
          </div>
          <div className="shrink-0">
            <CaixaExtras cashExpected={cashExpected} />
          </div>
        </div>
      )}
    </div>
  );
}
