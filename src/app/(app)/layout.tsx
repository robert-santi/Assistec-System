import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { ROLES, type Role } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { ensureLicenseOnlineCheck } from "@/lib/license";
import { redirect } from "next/navigation";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  // Reconferência online quando devida (>1 dia, bloqueio, teste a
  // registrar); sem rede a cada render — ver src/lib/license.ts.
  if ((await ensureLicenseOnlineCheck()).kind === "expired") redirect("/ativacao");
  const settings = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { tradeName: true },
  });
  return (
    <AppShell
      user={{
        name: session.name,
        role: ROLES[session.role as Role] || session.role,
      }}
      companyName={settings?.tradeName?.trim() || "Assistec System"}
    >
      {children}
    </AppShell>
  );
}
