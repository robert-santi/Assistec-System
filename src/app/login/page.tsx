import { LoginForm } from "@/components/forms/login-form";
import { Logo } from "@/components/logo";
import { InstallButton } from "@/components/pwa";
import { Badge } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { Check } from "lucide-react";
import { redirect } from "next/navigation";

// Depende do banco (quantidade de usuários), então nunca é pré-renderizada.
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // Sem nenhum usuário cadastrado, o primeiro acesso é a tela de configuração.
  const [count, settings, users] = await Promise.all([
    prisma.user.count(),
    prisma.settings.findUnique({ where: { id: "main" }, select: { tradeName: true } }),
    // Login por nome: equipe ativa da loja em cartões (nome + papel).
    prisma.user.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
  ]);
  if (count === 0) redirect("/setup");
  const companyName = settings?.tradeName?.trim() || "Assistec System";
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
            {companyName}
          </p>
          <h1 className="display mt-4 max-w-md text-5xl leading-[1.1]">
            Sua assistência organizada, do balcão à entrega.
          </h1>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
            Ordens de serviço, estoque, orçamentos, notas e caixa num só lugar.
          </p>
        </div>
        <ul className="relative grid grid-cols-2 gap-4 text-xs text-muted">
          <li className="flex items-center gap-2">
            <Check size={14} className="shrink-0 text-brass" />
            Orçamentos e notas fiscais
          </li>
          <li className="flex items-center gap-2">
            <Check size={14} className="shrink-0 text-brass" />
            Peças premium ou originais
          </li>
        </ul>
      </div>
      <div className="flex flex-1 items-center justify-center bg-paper-2 px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo light />
          </div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">Acesso</p>
          <h2 className="display mt-2 text-2xl text-ink sm:text-3xl">Entrar no painel</h2>
          <p className="mt-2 text-sm text-muted">Toque no seu nome e digite sua senha.</p>
          <LoginForm users={users} />
          <div className="mt-6">
            <InstallButton />
          </div>
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted">
            Cliente?{" "}
            <a href="/acompanhar" className="text-brass underline">
              Acompanhar sua OS
            </a>
            <Badge color="amber">Em breve</Badge>
          </p>
        </div>
      </div>
    </div>
  );
}
