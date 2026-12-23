import { InvoiceForm } from "@/components/forms/simple-forms";
import { Button, Card, PageHeader } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { guardArea } from "@/lib/actions/helpers";

export default async function NovaNotaPage() {
  await guardArea("/notas");
  const customers = await prisma.customer.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return (
    <div>
      <PageHeader
        kicker="Notas"
        title="Emitir documento"
        subtitle="Para NFS-e a partir de OS, abra a ordem e use o botão de emissão."
        actions={<Button href="/notas" variant="outline">Voltar</Button>}
      />
      <Card>
        {customers.length === 0 ? (
          <p className="text-sm text-muted">Cadastre um cliente primeiro.</p>
        ) : (
          <InvoiceForm customers={customers} />
        )}
      </Card>
    </div>
  );
}
