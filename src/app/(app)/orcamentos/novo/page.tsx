import { QuoteForm } from "@/components/forms/simple-forms";
import { Button, Card, PageHeader } from "@/components/ui";
import { prisma } from "@/lib/prisma";

export default async function NovoOrcamentoPage() {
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
      <PageHeader kicker="Orçamentos" title="Nova proposta" actions={<Button href="/orcamentos" variant="outline">Voltar</Button>} />
      <Card>
        {customers.length === 0 ? (
          <p className="text-sm text-muted">Cadastre um cliente primeiro.</p>
        ) : (
          <QuoteForm customers={customers} devices={devices} />
        )}
      </Card>
    </div>
  );
}
