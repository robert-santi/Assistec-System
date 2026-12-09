import { lookupOs } from "@/lib/actions/track";
import { prisma } from "@/lib/prisma";
import { phone, waLink } from "@/lib/format";
import { Button, Field, Input } from "@/components/ui";
import { Logo } from "@/components/logo";
import Link from "next/link";

export default async function AcompanharPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const { erro } = await searchParams;
  const settings = await prisma.settings.findUnique({ where: { id: "main" } });
  const wa = waLink(settings?.phone);
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <Logo light />
      <p className="mt-8 text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
        Acompanhar reparo
      </p>
      <h1 className="display mt-2 text-3xl text-ink">Onde está o seu aparelho?</h1>
      <p className="mt-2 text-sm text-muted">
        Digite o código da OS que enviamos no WhatsApp (ex.: AST-2026-00001).
      </p>
      <form action={lookupOs} className="mt-6 space-y-4">
        <Field label="Código da OS">
          <Input name="code" placeholder="AST-2026-00001" required autoCapitalize="characters" />
        </Field>
        {erro && (
          <p className="text-sm text-danger">Não encontramos essa OS. Confira o código e tente de novo.</p>
        )}
        <Button className="w-full">Consultar</Button>
      </form>
      {wa && (
        <p className="mt-6 text-xs text-muted">
          Sem o código? Chame no WhatsApp{" "}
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
