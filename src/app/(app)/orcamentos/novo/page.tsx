import { QuoteForm } from "@/components/forms/simple-forms";
import { Button, Card, PageHeader } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { getBranchProfile } from "@/lib/branch-server";


export default async function NovoOrcamentoPage() {
  const profile = await getBranchProfile();
  const [customers, devices] = await Promise.all([
    prisma.customer.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.device.findMany({
      select: { id: true, customerId: true, brand: true, model: true },
    }),
  ]);
  return (
    <div>
      <PageHeader kicker={profile.quoteLabel} title="Nova proposta" actions={<Button href="/orcamentos" variant="outline">Voltar</Button>} />
      <Card>
        {customers.length === 0 ? (
          <p className="text-sm text-muted">Cadastre um {profile.customerSingular.toLowerCase()} primeiro.</p>
        ) : (
          <QuoteForm customers={customers} devices={devices} branch={profile.id} />
        )}
      </Card>
    </div>
  );
}
