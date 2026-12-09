import { OsForm } from "@/components/forms/os-form";
import { Button, PageHeader } from "@/components/ui";
import { prisma } from "@/lib/prisma";

export default async function NovaOsPage() {
  const [customers, devices, techs] = await Promise.all([
    prisma.customer.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.device.findMany({ where: { active: true }, orderBy: { createdAt: "desc" } }),
    prisma.user.findMany({ where: { role: "TECNICO", active: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div>
      <PageHeader
        kicker="Nova OS"
        title="Abrir ordem de serviço"
        subtitle="Identifique o cliente, o equipamento e registre o estado na entrada."
        actions={<Button href="/os" variant="outline">Voltar</Button>}
      />
      <OsForm customers={customers} devices={devices} techs={techs} />
    </div>
  );
}
