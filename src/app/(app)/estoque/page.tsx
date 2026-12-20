import { Button, Card, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { ProductForm, StockMoveForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { prisma } from "@/lib/prisma";
import { money, dateTime } from "@/lib/format";
import { PRODUCT_CATEGORIES } from "@/lib/constants";
import { deleteProduct, setProductActive } from "@/lib/actions/inventory";
import { StockImport } from "@/components/stock-import";
import Link from "next/link";

export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { edit } = await searchParams;
  const [products, suppliers, moves] = await Promise.all([
    prisma.product.findMany({ orderBy: { name: "asc" }, include: { supplier: true } }),
    prisma.supplier.findMany({ orderBy: { name: "asc" } }),
    prisma.stockMovement.findMany({
      take: 12,
      orderBy: { createdAt: "desc" },
      include: { product: true, user: true },
    }),
  ]);
  const value = products.reduce((s, p) => s + p.stock * p.costPrice, 0);
  const saleValue = products.reduce((s, p) => s + p.stock * p.salePrice, 0);
  const editing = products.find((p) => p.id === edit);
  return (
    <div>
      <PageHeader
        kicker="Almoxarifado"
        title="Estoque"
        subtitle={`Custo em prateleira ${money(value)} · potencial de venda ${money(saleValue)}`}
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
          </>
        }
      />
      <Card pad={false} className="mb-4">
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
            {products.map((p) => (
              <tr key={p.id} className={`${p.stock <= p.minStock ? "bg-rose-50/60" : ""} ${!p.active ? "opacity-60" : ""}`}>
                <Td className="font-mono text-xs">{p.sku}</Td>
                <Td>
                  <p className="font-medium">{p.name} {!p.active && <Badge color="zinc">Inativo</Badge>}</p>
                  <p className="text-xs text-muted">{p.brand} {p.supplier ? `· ${p.supplier.name}` : ""}</p>
                </Td>
                <Td>{PRODUCT_CATEGORIES[p.category as keyof typeof PRODUCT_CATEGORIES] || p.category}</Td>
                <Td>{money(p.costPrice)}</Td>
                <Td>{money(p.salePrice)}</Td>
                <Td className="font-semibold">{p.stock}</Td>
                <Td>{p.minStock}</Td>
                <Td>{p.location || "—"}</Td>
                <Td>
                  <div className="space-y-2">
                    <Link href={`/estoque?edit=${p.id}`} className="text-xs font-semibold text-brass hover:underline">
                      Editar
                    </Link>
                    <Link href={`/estoque/etiquetas?ids=${p.id}`} className="ml-2 text-xs text-muted hover:underline">
                      Etiqueta
                    </Link>
                    <RecordActions
                      active={p.active}
                      inactivate={setProductActive.bind(null, p.id, false)}
                      activate={setProductActive.bind(null, p.id, true)}
                      destroy={deleteProduct.bind(null, p.id)}
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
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
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Movimentar</p>
            <StockMoveForm products={products} />
          </Card>
          <Card>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Últimas movimentações</p>
            <ul className="space-y-2 text-sm">
              {moves.map((m) => (
                <li key={m.id} className="flex justify-between gap-2">
                  <span>
                    <Badge color={m.type === "SAIDA" ? "rose" : "emerald"}>{m.type}</Badge> {m.product.name} · {m.qty}
                  </span>
                  <span className="text-xs text-muted">{dateTime(m.createdAt)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
