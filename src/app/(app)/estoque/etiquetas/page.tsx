import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { Button } from "@/components/ui";
import { LabelsClient } from "@/components/labels-client";

export const dynamic = "force-dynamic";

export default async function EtiquetasPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>;
}) {
  const { ids } = await searchParams;
  const list = (ids || "").split(",").filter(Boolean);
  const [products, settings] = await Promise.all([
    list.length
      ? prisma.product.findMany({ where: { id: { in: list } } })
      : prisma.product.findMany({ where: { active: true }, take: 24, orderBy: { name: "asc" } }),
    prisma.settings.findUnique({ where: { id: "main" } }),
  ]);
  const shopName = settings?.tradeName?.trim() || "Assistec System";

  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Button href="/estoque" variant="outline">
          Voltar
        </Button>
      </div>
      <LabelsClient
        shopName={shopName}
        products={products.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          barcode: p.barcode,
          imei: p.category === "APARELHO" ? p.imei1 : null,
          price: money(p.salePrice),
        }))}
      />
    </div>
  );
}
