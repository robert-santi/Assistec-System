import { SetupForm } from "@/components/forms/setup-form";
import { Logo } from "@/components/logo";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";

// Depende da sessão e do banco, então nunca é pré-renderizada.
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const session = await getSession();
  if (session) redirect("/");
  const count = await prisma.user.count();
  if (count > 0) redirect("/login");

  return (
    <div className="flex min-h-dvh">
      <div aria-hidden className="window-drag fixed inset-x-0 top-0 z-30 h-[env(titlebar-area-height,0px)]" />
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-sidebar p-10 text-ink lg:flex">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-16 right-[8%] h-72 w-72 rounded-full bg-[rgba(43,143,255,.22)] blur-[40px]" />
          <div className="absolute bottom-10 -left-10 h-56 w-56 rounded-full bg-[rgba(13,99,216,.18)] blur-[40px]" />
        </div>
        <div className="relative">
          <Logo />
        </div>
        <div className="relative">
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-brass">
            Primeiro acesso
          </p>
          <h1 className="display mt-4 max-w-md text-5xl leading-[1.1]">
            Crie o acesso do administrador.
          </h1>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
            Não existe login padrão. O usuário criado aqui é o administrador do
            Assistec System neste computador. Se esquecer a senha, dá para
            recuperar com a chave de licença da loja — e a senha dos
            funcionários o administrador redefine na tela Equipe.
          </p>
        </div>
        <ul className="relative grid grid-cols-2 gap-4 text-xs text-muted">
          <li>Orçamentos e notas fiscais</li>
          <li>Peças premium ou originais</li>
        </ul>
      </div>
      <div className="flex flex-1 items-center justify-center bg-paper-2 px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo light />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
            Primeiro acesso
          </p>
          <h2 className="display mt-2 text-2xl text-ink sm:text-3xl">Configurar acesso</h2>
          <p className="mt-2 text-sm text-muted">
            Crie o usuário administrador para entrar no painel.
          </p>
          <SetupForm />
        </div>
      </div>
    </div>
  );
}
