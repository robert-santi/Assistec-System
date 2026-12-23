import { OsForm } from "@/components/forms/os-form";
import { Button, PageHeader } from "@/components/ui";
import { prisma } from "@/lib/prisma";

export default async function NovaOsPage() {
  // Select enxuto: o formulário é componente cliente, então tudo aqui
  // vai no payload da página — passwordHash e unlockCode ficam fora.
  const [customers, devices, techs] = await Promise.all([
    prisma.customer.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, document: true },
    }),
    prisma.device.findMany({
      where: { active: true },
      orderBy: { createdAt: "desc" },
      select: { id: true, customerId: true, brand: true, model: true, type: true, imei: true },
    }),
    prisma.user.findMany({
      where: { role: "TECNICO", active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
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
