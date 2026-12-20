import { prisma } from "@/lib/prisma";
import { phone, waLink } from "@/lib/format";
import { Badge } from "@/components/ui";
import { Logo } from "@/components/logo";
import { parseBusinessHours, shopOpenStatus } from "@/lib/business-hours";
import Link from "next/link";

// Acompanhamento do cliente trancado por enquanto: a função ainda não está
// disponível. A página continua existindo para não quebrar os links, mas só
// mostra o selo "Em breve".
// Depende do banco (telefone da oficina), então nunca é pré-renderizada.
export const dynamic = "force-dynamic";

export default async function AcompanharPage() {
  const settings = await prisma.settings.findUnique({ where: { id: "main" } });
  const wa = waLink(settings?.phone);
  const openStatus = shopOpenStatus(parseBusinessHours(settings?.businessHours));
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <Logo light />
      <p className="mt-8 text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
        Acompanhar reparo
      </p>
      <h1 className="display mt-2 text-3xl text-ink">Onde está o seu aparelho?</h1>
      <div className="mt-4">
        <Badge color="amber">Em breve</Badge>
      </div>
      <p className="mt-4 text-sm text-muted">
        O acompanhamento do reparo pelo cliente ainda não está disponível. Assim que
        estiver no ar, você vai poder consultar o andamento da sua OS por aqui.
      </p>
      {openStatus.configured && (
        <p
          className={`mt-5 rounded-xl border px-4 py-3 text-sm ${
            openStatus.open
              ? "border-ok/40 bg-ok/10 text-ok"
              : "border-danger/40 bg-danger/10 text-danger"
          }`}
        >
          {openStatus.open
            ? `A loja está aberta agora. ${openStatus.detail}.`
            : `A loja está fechada agora. ${openStatus.detail}.`}
        </p>
      )}
      {wa && (
        <p className="mt-6 text-xs text-muted">
          Enquanto isso, chame no WhatsApp{" "}
          <a className="text-brass underline" href={wa}>
            {phone(settings?.phone)}
          </a>
          .
        </p>
      )}
      <Link href="/login" className="mt-8 text-xs text-muted hover:text-brass">
        Área da oficina
      </Link>
    </div>
  );
}
