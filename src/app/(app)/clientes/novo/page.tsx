import { CustomerForm } from "@/components/forms/simple-forms";
import { Button, Card, PageHeader } from "@/components/ui";
import { getBranchProfile } from "@/lib/branch-server";


export default async function NovoClientePage() {
  const profile = await getBranchProfile();
  return (
    <div>
      <PageHeader kicker={profile.customerLabel} title={`Novo ${profile.customerSingular.toLowerCase()}`} actions={<Button href="/clientes" variant="outline">Voltar</Button>} />
      <Card>
        <CustomerForm branch={profile.id} />
      </Card>
    </div>
  );
}
