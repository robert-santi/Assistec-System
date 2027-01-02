import { OsForm } from "@/components/forms/os-form";
import { OsWizard } from "@/components/forms/os-wizard";
import { Button, PageHeader } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBranchProfile } from "@/lib/branch-server";

export default async function NovaOsPage({
  searchParams,
}: {
  searchParams: Promise<{ simples?: string; geral?: string }>;
}) {
  const sp = await searchParams;
  const profile = await getBranchProfile();
  const session = await getSession();
  const me = session
    ? await prisma.user.findUnique({
        where: { id: session.id },
        select: { uiMode: true },
      })
    : null;
  // Modo Simples abre o assistente em janelas; Geral mantém o formulário
  // completo. ?simples=1 / ?geral=1 forçam um dos dois.
  const simples =
    sp.geral === "1" ? false : sp.simples === "1" || me?.uiMode === "SIMPLES";
  // Select enxuto: o formulário é componente cliente, então tudo aqui
  // vai no payload da página — passwordHash e unlockCode ficam fora.
  const [customers, devices, techs] = await Promise.all([
    prisma.customer.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        document: true,
        phone: true,
        whatsapp: true,
      },
    }),
    prisma.device.findMany({
      where: { active: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        customerId: true,
        brand: true,
        model: true,
        type: true,
        color: true,
        imei: true,
      },
    }),
    prisma.user.findMany({
      where: { role: "TECNICO", active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  if (simples) {
    return (
      <OsWizard
        customers={customers}
        devices={devices}
        userId={session?.id || "local"}
        branch={profile.id}
      />
    );
  }
  return (
    <div>
      <PageHeader
        kicker={profile.newOsLabel}
        title={profile.openOsLabel}
        subtitle={`Identifique o ${profile.customerSingular.toLowerCase()}, o ${profile.deviceSingular.toLowerCase()} e registre tudo na entrada.`}
        actions={<Button href="/os" variant="outline">Voltar</Button>}
      />
      <OsForm customers={customers} devices={devices} techs={techs} branch={profile.id} />
    </div>
  );
}
