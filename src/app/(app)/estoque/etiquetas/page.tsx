import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { Button } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export default async function EtiquetasPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  const { ids } = await searchParams;
  const list = (ids || "").split(",").filter(Boolean);
  const products = list.length
    ? await prisma.product.findMany({ where: { id: { in: list } } })
    : await prisma.product.findMany({ where: { active: true }, take: 24, orderBy: { name: "asc" } });

  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Button href="/estoque" variant="outline">
          Voltar
        </Button>
        <PrintButton />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
        {products.map((p) => (
          <div key={p.id} className="break-inside-avoid rounded-lg border border-ink p-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wide">Assistec System</p>
            <p className="mt-1 text-sm font-bold leading-tight">{p.name}</p>
            <p className="mt-2 font-mono text-lg tracking-[0.2em]">{p.barcode || p.sku}</p>
            <p className="text-[11px] text-muted">SKU {p.sku}</p>
            <p className="mt-1 text-base font-semibold">{money(p.salePrice)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
