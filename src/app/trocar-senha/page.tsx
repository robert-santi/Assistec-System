import { ChangeOwnPasswordForm } from "@/components/password-forms";
import { Logo } from "@/components/logo";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";

// Depende da sessão e do banco, então nunca é pré-renderizada.
export const dynamic = "force-dynamic";

// Troca obrigatória: o administrador definiu uma senha temporária para este
// usuário. Ele só entra no painel depois de definir a senha definitiva.
export default async function TrocarSenhaPage() {
  const session = await getSession();
  if (!session) redirect("/login?expirada=1");
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { name: true, mustChangePassword: true },
  });
  if (!user) redirect("/login?expirada=1");

  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper-2 px-5 py-8">
      <div aria-hidden className="window-drag fixed inset-x-0 top-0 z-30 h-[env(titlebar-area-height,0px)]" />
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <Logo light />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
          Senha temporária
        </p>
        <h2 className="display mt-2 text-2xl text-ink sm:text-3xl">
          Defina sua nova senha
        </h2>
        <p className="mt-2 text-sm text-muted">
          Olá, {user.name}. O administrador redefiniu sua senha — confirme a
          senha temporária que você acabou de usar e escolha a sua senha
          definitiva para entrar no painel.
        </p>
        <div className="mt-8">
          <ChangeOwnPasswordForm redirectAfter />
        </div>
      </div>
    </div>
  );
}
