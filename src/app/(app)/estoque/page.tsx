import { Button, Card, PageHeader, Stat, TableWrap, Td, Th, Badge, Empty } from "@/components/ui";
import { ProductForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { StockMoveButton } from "@/components/stock-move";
import { prisma } from "@/lib/prisma";
import { money, dateTime } from "@/lib/format";
import { PRODUCT_CATEGORIES, STOCK_MOVE_TYPES } from "@/lib/constants";
import { deleteProduct, setProductActive } from "@/lib/actions/inventory";
import { StockImport } from "@/components/stock-import";
import Link from "next/link";
import { productFiscalIssues } from "@/lib/fiscal-product";

export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { edit } = await searchParams;
  const [products, suppliers, settings, moves] = await Promise.all([
    prisma.product.findMany({
      orderBy: { name: "asc" },
      take: 500,
      include: { supplier: { select: { name: true } } },
    }),
    prisma.supplier.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.settings.findUnique({ where: { id: "main" } }),
    prisma.stockMovement.findMany({
      take: 12,
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { name: true } },
        user: { select: { name: true } },
      },
    }),
  ]);
  const active = products.filter((p) => p.active);
  const value = active.reduce((s, p) => s + p.stock * p.costPrice, 0);
  const saleValue = active.reduce((s, p) => s + p.stock * p.salePrice, 0);
  const lowStock = active.filter((p) => p.stock <= p.minStock);
  const editing = products.find((p) => p.id === edit);
  const moveProducts = products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    stock: p.stock,
    active: p.active,
  }));
  return (
    <div>
      <PageHeader
        kicker="Almoxarifado"
        title="Estoque"
        subtitle="Peças e acessórios da loja: entrada por nota, planilha ou lançamento manual."
        actions={
          <>
            <Button href="/api/estoque/exportar?formato=xlsx" variant="outline" size="sm">
              Exportar Excel
            </Button>
            <Button href="/api/estoque/exportar?formato=pdf" variant="outline" size="sm">
              Exportar PDF
            </Button>
            <Button href="/estoque/etiquetas" variant="outline" size="sm">
              Etiquetas
            </Button>
            <StockMoveButton products={moveProducts} />
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Produtos ativos" value={String(active.length)} hint={`${products.length - active.length} inativo(s)`} />
        <Stat label="Custo em prateleira" value={money(value)} tone="brass" />
        <Stat label="Potencial de venda" value={money(saleValue)} tone="ok" />
        <Stat
          label="Estoque baixo"
          value={String(lowStock.length)}
          hint={lowStock.length ? lowStock.slice(0, 3).map((p) => p.name).join(", ") : "Nada abaixo do mínimo."}
          tone={lowStock.length ? "danger" : "ok"}
        />
      </div>

      <Card pad={false} className="mb-4 overflow-hidden">
        {products.length === 0 ? (
          <Empty
            title="Nenhum produto ainda"
            text="Cadastre o primeiro produto abaixo ou importe a nota do fornecedor pelo XML — o estoque se alimenta sozinho."
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>SKU</Th>
                <Th>Produto</Th>
                <Th>Cat.</Th>
                <Th>Custo</Th>
                <Th>Venda</Th>
                <Th>Estoque</Th>
                <Th>Mín.</Th>
                <Th>Local</Th>
                <Th>Ações</Th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const low = p.active && p.stock <= p.minStock;
                return (
                  <tr key={p.id} className={`${low ? "bg-rose-500/5" : ""} ${!p.active ? "opacity-60" : ""}`}>
                    <Td className="font-mono text-xs text-muted">{p.sku}</Td>
                    <Td>
                      <p className="font-medium text-ink">
                        {p.name} {!p.active && <Badge color="zinc">Inativo</Badge>}
                        {low && <Badge color="rose">Estoque baixo</Badge>}
                        {settings?.fiscalEnabled && productFiscalIssues(p, settings).length > 0 && (
                          <Badge color="amber">Fiscal incompleto: {productFiscalIssues(p, settings).join(", ")}</Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        {p.brand} {p.supplier ? `· ${p.supplier.name}` : ""}
                      </p>
                    </Td>
                    <Td className="text-muted">
                      {PRODUCT_CATEGORIES[p.category as keyof typeof PRODUCT_CATEGORIES] || p.category}
                    </Td>
                    <Td className="tnum">{money(p.costPrice)}</Td>
                    <Td className="tnum font-medium text-ink">{money(p.salePrice)}</Td>
                    <Td>
                      <span
                        className={`tnum inline-flex min-w-9 items-center justify-center rounded-lg px-2 py-1 text-sm font-bold ring-1 ring-inset ${
                          low
                            ? "bg-rose-400/10 text-rose-300 ring-rose-400/30"
                            : "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25"
                        }`}
                      >
                        {p.stock}
                      </span>
                    </Td>
                    <Td className="tnum text-muted">{p.minStock}</Td>
                    <Td className="text-muted">{p.location || "—"}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <StockMoveButton
                          products={moveProducts}
                          initialProductId={p.id}
                          variant="ghost"
                          label="Movimentar"
                        />
                        <Link href={`/estoque?edit=${p.id}`} className="text-xs font-semibold text-brass hover:underline">
                          Editar
                        </Link>
                        <Link href={`/estoque/etiquetas?ids=${p.id}`} className="text-xs text-muted hover:underline">
                          Etiqueta
                        </Link>
                      </div>
                      <div className="mt-1">
                        <RecordActions
                          active={p.active}
                          inactivate={setProductActive.bind(null, p.id, false)}
                          activate={setProductActive.bind(null, p.id, true)}
                          destroy={deleteProduct.bind(null, p.id)}
                        />
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            {editing ? "Editar produto" : "Novo produto"}
          </p>
          <ProductForm suppliers={suppliers} product={editing} />
          {editing && (
            <Link href="/estoque" className="mt-2 inline-block text-xs text-brass underline">
              Cancelar edição
            </Link>
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <StockImport />
          </Card>
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                Últimas movimentações
              </p>
              <StockMoveButton products={moveProducts} variant="outline" />
            </div>
            {moves.length === 0 ? (
              <p className="text-sm text-muted">
                Nenhuma movimentação ainda. Use “Lançar manualmente” para registrar a primeira.
              </p>
            ) : (
              <ul className="divide-y divide-line/50">
                {moves.map((m) => {
                  const meta =
                    STOCK_MOVE_TYPES[m.type as keyof typeof STOCK_MOVE_TYPES] ??
                    { label: m.type, color: "slate", sign: 1 };
                  return (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge color={meta.color}>{meta.label}</Badge>
                          <span className="truncate font-medium text-ink">{m.product.name}</span>
                          <span className={`tnum font-bold ${meta.sign < 0 ? "text-danger" : "text-ok"}`}>
                            {meta.sign < 0 ? "−" : "+"}
                            {m.qty}
                          </span>
                        </span>
                        {(m.reason || m.user) && (
                          <span className="mt-0.5 block truncate text-xs text-muted">
                            {[m.reason, m.user?.name].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-xs text-muted">{dateTime(m.createdAt)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
