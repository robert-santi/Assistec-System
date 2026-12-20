import { RecoveryForm } from "@/components/password-forms";
import { Logo } from "@/components/logo";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { redirect } from "next/navigation";

// Depende da sessão e do banco, então nunca é pré-renderizada.
export const dynamic = "force-dynamic";

export default async function RecuperarSenhaPage() {
  const session = await getSession();
  if (session) redirect("/");
  const count = await prisma.user.count();
  if (count === 0) redirect("/setup");

  return (
    <div className="flex min-h-dvh">
      <div aria-hidden className="window-drag fixed inset-x-0 top-0 z-30 h-[env(titlebar-area-height,0px)]" />
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-[linear-gradient(to_bottom,var(--side-1),var(--sidebar)_45%,var(--side-2))] p-10 text-ink lg:flex">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-16 right-[8%] h-72 w-72 rounded-full bg-[rgba(43,143,255,.22)] blur-[40px]" />
          <div className="absolute bottom-10 -left-10 h-56 w-56 rounded-full bg-[rgba(13,99,216,.18)] blur-[40px]" />
        </div>
        <div className="relative">
          <Logo />
        </div>
        <div className="relative">
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-brass">
            Recuperação de acesso
          </p>
          <h1 className="display mt-4 max-w-md text-5xl leading-[1.1]">
            Esqueceu a senha do administrador?
          </h1>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
            Com a chave de licença da loja você define uma nova senha aqui
            mesmo, sem e-mail e sem perder nenhum dado.
          </p>
        </div>
        <p className="relative text-xs text-muted">
          Funcionário que esqueceu a senha? O administrador redefine na tela
          Equipe.
        </p>
      </div>
      <div className="flex flex-1 items-center justify-center bg-paper-2 px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo light />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
            Recuperação de acesso
          </p>
          <h2 className="display mt-2 text-2xl text-ink sm:text-3xl">
            Esqueci minha senha
          </h2>
          <p className="mt-2 text-sm text-muted">
            Cole a chave de licença da loja para definir uma nova senha de
            administrador.
          </p>
          <RecoveryForm />
          <p className="mt-6 text-center text-xs text-muted">
            Lembrou a senha?{" "}
            <Link href="/login" className="text-brass underline">
              Voltar ao login
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
