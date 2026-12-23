import { Button, Card, Empty, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { dateTime, money } from "@/lib/format";
import { guardArea } from "@/lib/actions/helpers";
import { cancelFiscal, refreshFiscal, retryFiscal } from "@/lib/actions/fiscal";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = { NFE: "NF-e", NFCE: "NFC-e", NFSE: "NFS-e" };

export default async function NotasFiscaisPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  await guardArea("/notas-fiscais");
  const sp = await searchParams;
  const [docs, settings] = await Promise.all([
    prisma.fiscalDocument.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.settings.findUnique({ where: { id: "main" } }),
  ]);
  return (
    <div>
      <PageHeader
        kicker="Fiscal"
        title="Notas fiscais"
        subtitle={
          settings?.fiscalEnabled
            ? `Módulo ligado em ${settings.fiscalEnv === "producao" ? "produção" : "homologação"}. Emita pelo Caixa (venda) ou pela OS (serviço/peças).`
            : "Módulo fiscal desligado. Ligue em Configurações → Fiscal (comece em homologação)."
        }
      />
      {sp.erro && <p className="mb-4 rounded-xl bg-danger/10 px-3 py-2 text-sm">{sp.erro}</p>}
      <Card pad={false}>
        {docs.length === 0 ? (
          <Empty
            title="Nenhuma nota fiscal ainda"
            text="Com o módulo ligado, emita a NFC-e/NF-e pela venda no Caixa e a NFS-e pela OS."
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Tipo</Th><Th>Número</Th><Th>Ambiente</Th><Th>Status</Th>
                <Th>Total</Th><Th>Chave</Th><Th>Quando</Th><Th>Ações</Th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <Td className="font-medium">{TYPE_LABEL[d.type] || d.type}</Td>
                  <Td>{d.series}/{d.number}</Td>
                  <Td>{d.environment === "producao" ? "Produção" : "Homologação"}</Td>
                  <Td>
                    {d.status}
                    {d.rejectionReason && (
                      <span className="block max-w-xs text-xs text-danger">{d.rejectionReason}</span>
                    )}
                  </Td>
                  <Td>{money(d.total)}</Td>
                  <Td className="max-w-[140px] truncate text-xs">{d.accessKey || "—"}</Td>
                  <Td>{dateTime(d.createdAt)}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1">
                      {d.xmlPath && (
                        <Button href={`/api/fiscal/${d.id}/xml`} variant="outline" size="sm">XML</Button>
                      )}
                      {d.pdfPath && (
                        <Button href={`/api/fiscal/${d.id}/pdf`} variant="outline" size="sm">PDF</Button>
                      )}
                      {(d.status === "PROCESSANDO" || d.status === "PENDENTE") && (
                        <form action={refreshFiscal.bind(null, d.id)}>
                          <Button type="submit" variant="outline" size="sm">Atualizar</Button>
                        </form>
                      )}
                      {(d.status === "ERRO" || d.status === "REJEITADA") && (
                        <form action={retryFiscal.bind(null, d.id)}>
                          <Button type="submit" variant="outline" size="sm">Tentar de novo</Button>
                        </form>
                      )}
                      {d.status === "AUTORIZADA" && (
                        <form action={cancelFiscal.bind(null, d.id)} className="flex gap-1">
                          <input
                            name="reason"
                            required
                            minLength={15}
                            placeholder="Justificativa (15+)"
                            className="h-8 w-36 rounded-lg border border-line bg-paper-2/80 px-2 text-xs"
                          />
                          <Button type="submit" variant="outline" size="sm">Cancelar</Button>
                        </form>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">
        Cancelamento tem prazo legal (NFC-e até 30 min, NF-e até 24h em
        regra). XML/PDF ficam guardados no programa; exporte para o contador
        pela pasta fiscal dos dados quando precisar.
      </p>
    </div>
  );
}
