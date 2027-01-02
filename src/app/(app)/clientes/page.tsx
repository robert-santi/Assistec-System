import { Button, Card, Empty, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { documentBr, phone } from "@/lib/format";
import Link from "next/link";
import { getBranchProfile } from "@/lib/branch-server";

export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const profile = await getBranchProfile();
  const customers = await prisma.customer.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q } },
            { document: { contains: q } },
            { phone: { contains: q } },
            { email: { contains: q } },
          ],
        }
      : undefined,
    orderBy: { name: "asc" },
    take: 300,
    include: { _count: { select: { workOrders: true, devices: true } } },
  });
  return (
    <div>
      <PageHeader
        kicker="Cadastros"
        title={profile.customerLabel}
        subtitle={`Pessoa física e jurídica, histórico de ${profile.osLabel.toLowerCase()} e ${profile.deviceLabel.toLowerCase()}.`}
        actions={<Button href="/clientes/novo">Novo {profile.customerSingular.toLowerCase()}</Button>}
      />
      <form className="mb-5">
        <input
          name="q"
          defaultValue={q}
          placeholder="Nome, CPF/CNPJ, telefone…"
          className="h-11 w-full max-w-md rounded-[14px] border border-line bg-paper-2/80 px-3.5 text-sm text-ink shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)] outline-none transition placeholder:text-muted/60 hover:border-brass/35 focus:border-brass/70 focus:ring-4 focus:ring-brass/15"
        />
      </form>
      <Card pad={false}>
        {customers.length === 0 ? (
          <Empty title={`Nenhum ${profile.customerSingular.toLowerCase()}`} text={`Cadastre o primeiro ${profile.customerSingular.toLowerCase()} da loja.`} action={<Button href="/clientes/novo">Cadastrar</Button>} />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>{profile.customerSingular}</Th>
                <Th>Documento</Th>
                <Th>Contato</Th>
                <Th>Cidade</Th>
                <Th>{profile.osSingular}</Th>
                <Th>{profile.deviceLabel}</Th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-paper/50">
                  <Td>
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-sm font-bold text-white shadow-[0_6px_18px_var(--glow)]">
                        {c.name.trim().charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <Link href={`/clientes/${c.id}`} className="font-semibold text-ink hover:underline">
                          {c.name}
                        </Link>
                        <p className="text-xs text-muted">
                          {c.type === "PJ" ? "Pessoa jurídica" : "Pessoa física"}
                          {!c.active ? " · inativo" : ""}
                        </p>
                      </div>
                    </div>
                  </Td>
                  <Td>{documentBr(c.document)}</Td>
                  <Td>
                    {phone(c.phone)}
                    <p className="text-xs text-muted">{c.email}</p>
                  </Td>
                  <Td>
                    {c.city || "—"}
                    {c.state ? `/${c.state}` : ""}
                  </Td>
                  <Td>{c._count.workOrders}</Td>
                  <Td>{c._count.devices}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
