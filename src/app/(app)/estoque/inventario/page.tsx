import { Card } from "@/components/ui";
import { InventoryCount } from "@/components/inventory-count";
import { prisma } from "@/lib/prisma";
import { getBranchProfile } from "@/lib/branch-server";


export default async function InventarioPage() {
  const profile = await getBranchProfile();
  const products = await prisma.product.findMany({
    where: { active: true },
    select: { id: true, sku: true, barcode: true, name: true, stock: true, category: true, imei1: true, imei2: true },
    orderBy: { name: "asc" },
  });
  return (
    <div>
      <div className="mb-5">
        <h1 className="text-3xl font-bold tracking-tight">📋 Inventário</h1>
        <p className="mt-1 text-sm text-muted">{profile.features.imei ? "Bipe código de barras ou IMEI, confira a diferença e aplique o ajuste." : "Bipe o código de barras, confira a diferença e aplique o ajuste."}</p>
      </div>
      <Card><InventoryCount products={products} branch={profile.id} /></Card>
    </div>
  );
}
