import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { ActivationForm } from "@/components/system-cards";
import { ensureLicenseOnlineCheck } from "@/lib/license";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Tela de ativação: aparece quando o teste de 15 dias ou a licença vencem,
// quando o servidor bloqueia a chave ou quando a folga offline acaba.
// Os dados ficam preservados — só o uso fica bloqueado até ativar uma chave.
// A reconferência online roda antes de decidir (com trava anti-martelada),
// então conectar à internet e atualizar a página pode liberar sozinho;
// colar a mesma chave força uma conferência nova na hora.
export default async function AtivacaoPage() {
  const status = await ensureLicenseOnlineCheck();
  if (status.kind !== "expired") redirect("/");
  const settings = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { tradeName: true },
  });
  const companyName = settings?.tradeName?.trim() || "Assistec System";
  const message = status.message;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper-2 px-5 py-8">
      <div aria-hidden className="window-drag fixed inset-x-0 top-0 z-30 h-[env(titlebar-area-height,0px)]" />
      <div className="w-full max-w-md">
        <div className="mb-8">
          <Logo light />
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
          {companyName}
        </p>
        <h1 className="display mt-2 text-2xl text-ink sm:text-3xl">Ativar o Assistec System</h1>
        <p className="mb-6 mt-2 text-sm leading-relaxed text-muted">
          {message} Seus dados estão preservados — nada foi apagado.
        </p>
        <ActivationForm redirectAfter />
        <p className="mt-6 text-center text-sm text-muted">
          Já ativou?{" "}
          <Link href="/" className="font-semibold text-brass hover:underline">
            Entrar no programa
          </Link>
        </p>
      </div>
    </div>
  );
}
