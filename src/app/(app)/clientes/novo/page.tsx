import { CustomerForm } from "@/components/forms/simple-forms";
import { Button, Card, PageHeader } from "@/components/ui";

export default function NovoClientePage() {
  return (
    <div>
      <PageHeader kicker="Clientes" title="Novo cliente" actions={<Button href="/clientes" variant="outline">Voltar</Button>} />
      <Card>
        <CustomerForm />
      </Card>
    </div>
  );
}
