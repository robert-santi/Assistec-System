import { Button, Card } from "@/components/ui";
import { CaixaPos } from "@/components/caixa-pos";
import { prisma } from "@/lib/prisma";
import { getBranchProfile } from "@/lib/branch-server";

// PDV focado só em venda (protótipo aprovado 31/12/2026): sem sangria e
// sem informação de caixa — gestão fica na tela Caixa. Só vende com
// caixa aberto; botão pequeno "Abrir OS" abre o fluxo em etapas do
// Sistema Simples (Cliente → Equipamento → Defeito/senha → Impressão).
export default async function PdvPage() {
  const [open, products, settings, customers] = await Promise.all([
    prisma.cashRegister.findFirst({ where: { status: "ABERTO" }, select: { id: true } }),
    prisma.product.findMany({
      where: { active: true },
      select: { id: true, sku: true, barcode: true, name: true, salePrice: true, stock: true, category: true, imei1: true, imei2: true, batteryHealth: true, deviceCondition: true },
      orderBy: { name: "asc" },
    }),
    prisma.settings.findUnique({ where: { id: "main" }, select: { pixKey: true, branch: true } }),
    prisma.customer.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const profile = await getBranchProfile();
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">PDV</h1>
          <p className="mt-1 text-sm text-muted">Só venda. Sem sangria, sem informação de caixa — balcão limpo e rápido.</p>
        </div>
        <div className="flex-1" />
        {open && (
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white/5 px-3.5 py-2 text-xs font-semibold">
            <span className="h-2 w-2 rounded-full bg-ok shadow-[0_0_10px_var(--ok)]" /> Balcão
          </span>
        )}
        <Button href="/os/nova?simples=1">{profile.icon} {profile.openOsLabel} →</Button>
      </div>
      {!open ? (
        <div className="flex min-h-[calc(100dvh-16rem)] items-center justify-center">
          <Card className="w-full max-w-[480px] text-center">
            <p className="text-base font-semibold">Caixa fechado</p>
            <p className="mt-2 text-sm text-muted">
              O PDV só vende com o caixa aberto. Abra o caixa para começar as vendas.
            </p>
            <div className="mt-4">
              <Button href="/caixa">Abrir caixa</Button>
            </div>
          </Card>
        </div>
      ) : (
        <div>
          <CaixaPos products={products} customers={customers} pixKey={settings?.pixKey || ""} branch={profile.id} />
        </div>
      )}
    </div>
  );
}
