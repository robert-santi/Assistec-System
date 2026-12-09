import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { ROLES, type Role } from "@/lib/constants";
import { redirect } from "next/navigation";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <AppShell
      user={{
        name: session.name,
        role: ROLES[session.role as Role] || session.role,
      }}
    >
      {children}
    </AppShell>
  );
}
