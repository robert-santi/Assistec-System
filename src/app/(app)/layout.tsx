import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { ROLES, type Role } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { ensureLicenseOnlineCheck } from "@/lib/license";
import { maybeScheduledCloudBackup } from "@/lib/cloud-backup";
import { maybeSyncTrackingOnOpen } from "@/lib/tracking-sync";
import { maybeSyncOwnerOnOpen } from "@/lib/owner-sync";
import { redirect } from "next/navigation";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login?expirada=1");
  // Reconferência online quando devida (>1 dia, bloqueio, teste a
  // registrar); sem rede a cada render — ver src/lib/license.ts.
  if ((await ensureLicenseOnlineCheck()).kind === "expired") redirect("/ativacao");
  // Senha temporária definida pelo admin: troca obrigatória antes do painel.
  const me = await prisma.user.findUnique({
    where: { id: session.id },
    select: { mustChangePassword: true, role: true },
  });
  if (me?.mustChangePassword) redirect("/trocar-senha");
  // Backup na nuvem diário (Fase A): dispara em segundo plano, sem travar
  // a navegação e sem quebrar nada se estiver sem internet.
  maybeScheduledCloudBackup();
  // Acompanhar OS (Fase B): re-espelha as OS abertas na nuvem em segundo
  // plano (trava de 30 min; cobre mudanças feitas offline).
  maybeSyncTrackingOnOpen();
  // Painel do dono: espelha o snapshot da loja (OS/caixa/estoque) e arma
  // a repetição de 2 minutos com o programa aberto.
  maybeSyncOwnerOnOpen();
  const [settings, users] = await Promise.all([
    prisma.settings.findUnique({
      where: { id: "main" },
      select: { tradeName: true, businessHours: true },
    }),
    // Equipe ativa para o seletor/troca de usuário do cabeçalho.
    prisma.user.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
  ]);
  return (
    <AppShell
      user={{
        id: session.id,
        name: session.name,
        role: ROLES[(me?.role || session.role) as Role] || session.role,
        roleKey: me?.role || session.role,
      }}
      users={users}
      companyName={settings?.tradeName?.trim() || "Assistec System"}
      businessHours={settings?.businessHours || ""}
    >
      {children}
    </AppShell>
  );
}
