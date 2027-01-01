import { Card } from "@/components/ui";
import { InventoryCount } from "@/components/inventory-count";
import { prisma } from "@/lib/prisma";

export default async function InventarioPage() {
  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, sku: true, barcode: true, name: true, stock: true, category: true, imei1: true, imei2: true },
    orderBy: { name: "asc" },
  });
  return (
    <div>
      <div className="mb-5">
        <h1 className="text-3xl font-bold tracking-tight">📋 Inventário</h1>
        <p className="mt-1 text-sm text-muted">Bipe código de barras ou IMEI, confira a diferença e aplique o ajuste.</p>
      </div>
      <Card><InventoryCount products={products} /></Card>
    </div>
  );
}
