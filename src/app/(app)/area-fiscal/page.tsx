import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Button, Card, Empty, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { FiscalCard, FiscalPresetCard } from "@/components/fiscal-card";
import { PlanLockedCard } from "@/components/plan-lock";
import { prisma } from "@/lib/prisma";
import { dateTime, money } from "@/lib/format";
import { guardArea } from "@/lib/actions/helpers";
import { cancelFiscal, refreshFiscal, retryFiscal } from "@/lib/actions/fiscal";
import { fiscalSecretsForUi } from "@/lib/fiscal";
import { productFiscalIssues } from "@/lib/fiscal-product";
import { hasCompletoPlan } from "@/lib/license";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TYPE_LABEL: Record<string, string> = {
  NFE: "NF-e",
  NFCE: "NFC-e",
  NFSE: "NFS-e",
};

const TABS = [
  { id: "notas", label: "Notas emitidas" },
  { id: "integracao", label: "Integração" },
  { id: "padroes", label: "Padrões da loja" },
  { id: "pendencias", label: "Pendências" },
] as const;

type Tab = (typeof TABS)[number]["id"];

// Área Fiscal: tudo que é fiscal num lugar só (substitui "Notas
// fiscais"). ADMIN/FINANCEIRO. Fiscal nunca bloqueia venda/OS e nasce
// desligado em homologação — produção só após homologação real.
export default async function AreaFiscalPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; erro?: string; fiscal?: string; fiscalErro?: string }>;
}) {
  await guardArea("/area-fiscal");
  const sp = await searchParams;
  const aba: Tab = TABS.some((t) => t.id === sp.aba) ? (sp.aba as Tab) : "notas";
  const completo = hasCompletoPlan();
  const [docs, settings, products] = await Promise.all([
    prisma.fiscalDocument.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.settings.findUnique({ where: { id: "main" } }),
    prisma.product.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      take: 1000,
      select: {
        id: true, sku: true, name: true, ncm: true, cfop: true, csosn: true,
        icmsCst: true, origin: true, cest: true, unit: true, taxUnit: true,
        taxQtyFactor: true, barcode: true, gtinTax: true, pisCst: true,
        cofinsCst: true, ipiCst: true, benefitCode: true, exTipi: true,
        creditRate: true, baseReduction: true, icmsRate: true, fcpRate: true,
        ipiRate: true, pisRate: true, cofinsRate: true,
      },
    }),
  ]);
  const secrets = fiscalSecretsForUi();
  const pendencias = settings
    ? products
        .map((p) => ({ product: p, issues: productFiscalIssues(p, settings) }))
        .filter((x) => x.issues.length > 0)
    : [];

  const checklist: { label: string; done: boolean; hint: string }[] = [
    {
      label: "Certificado A1 da loja",
      done: Boolean(secrets.a1Path),
      hint: secrets.a1ExpiresAt
        ? `válido até ${dateTime(new Date(secrets.a1ExpiresAt))}`
        : "informe o arquivo .pfx na Integração",
    },
    {
      label: "Token Contora (vendas NF-e/NFC-e)",
      done: secrets.hasContoraToken,
      hint: "conta da própria loja",
    },
    {
      label: "CSC e credenciamento",
      done: false,
      hint: "confirmar com o contador/SEFAZ na homologação",
    },
    {
      label: "Cidade, código de serviço e ISS",
      done: Boolean(settings?.fiscalCityCode && settings?.fiscalServiceCode),
      hint: "IBGE + 14.01.01/14.02.01 confirmados com o contador",
    },
    {
      label: "Padrão do ramo aplicado",
      done: Boolean(settings?.fiscalBranchPreset),
      hint: "aba Padrões da loja",
    },
    {
      label: "Teste em homologação",
      done: Boolean(settings?.fiscalEnabled && settings?.fiscalEnv === "homologacao"),
      hint: "produção só depois da homologação real passar",
    },
  ];

  return (
    <div>
      <PageHeader
        kicker="Fiscal"
        title="Área Fiscal"
        subtitle={
          settings?.fiscalEnabled
            ? `Módulo ligado em ${settings.fiscalEnv === "producao" ? "produção" : "homologação"}. Emita pelo Caixa (venda) ou pela OS (serviço).`
            : "Módulo fiscal desligado. Ligue na aba Integração, começando em homologação — venda e OS nunca travam por causa de nota."
        }
      />
      {sp.erro && <p className="mb-4 rounded-xl bg-danger/10 px-3 py-2 text-sm">{sp.erro}</p>}

      <Card className="mb-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Checklist de prontidão
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {checklist.map((item) => (
            <li key={item.label} className="flex items-start gap-2 text-sm">
              {item.done ? (
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-ok" />
              ) : (
                <Circle size={17} className="mt-0.5 shrink-0 text-muted" />
              )}
              <span>
                <span className={cn("font-medium", item.done ? "text-ink" : "text-muted")}>
                  {item.label}
                </span>
                <span className="block text-xs text-muted">{item.hint}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-line/70 bg-black/20 p-1" role="tablist" aria-label="Abas da Área Fiscal">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/area-fiscal?aba=${t.id}`}
            role="tab"
            aria-selected={aba === t.id}
            className={cn(
              "flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold transition",
              aba === t.id
                ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_6px_18px_var(--glow)]"
                : "text-muted hover:bg-[var(--hover)] hover:text-ink"
            )}
          >
            {t.label}
            {t.id === "pendencias" && pendencias.length > 0 && (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                {pendencias.length}
              </span>
            )}
          </Link>
        ))}
      </div>

      {aba === "notas" && (
        <>
          {!completo && (
            <Card className="mb-4">
              <PlanLockedCard
                title="Módulo fiscal"
                description="Emitir NF-e/NFC-e das vendas e NFS-e dos serviços faz parte do plano Completo. Notas já emitidas continuam aqui, consultáveis e canceláveis."
              />
            </Card>
          )}
          <Card pad={false}>
            {docs.length === 0 ? (
              <Empty
                title="Nenhuma nota fiscal ainda"
                text="Com o módulo ligado, emita a NFC-e/NF-e pela venda no Caixa e a NFS-e pelo serviço da OS."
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
            regra). XML/PDF ficam guardados no programa; exporte para o
            contador pela pasta fiscal dos dados quando precisar.
          </p>
        </>
      )}

      {aba === "integracao" &&
        (!completo ? (
          <Card className="mt-4">
            <PlanLockedCard
              title="Módulo fiscal"
              description="Emissão de NF-e/NFC-e das vendas e NFS-e dos serviços direto do programa, com o certificado da própria loja. Notas já emitidas continuam consultáveis e canceláveis em Notas emitidas."
            />
          </Card>
        ) : (
          settings && (
            <FiscalCard
              s={settings}
              secrets={secrets}
              section="integracao"
              message={sp.fiscal === "salvo" ? "Integração fiscal salva." : sp.fiscal}
              error={sp.fiscalErro}
            />
          )
        ))}

      {aba === "padroes" &&
        (!completo ? (
          <Card className="mt-4">
            <PlanLockedCard
              title="Módulo fiscal"
              description="Padrões fiscais da loja e preset do ramo fazem parte do plano Completo."
            />
          </Card>
        ) : (
          settings && (
            <>
              <FiscalPresetCard
                presetJson={settings.fiscalBranchPreset}
                message={sp.fiscal && sp.fiscal !== "salvo" ? sp.fiscal : undefined}
                error={sp.fiscalErro}
              />
              <details className="mt-4">
                <summary className="cursor-pointer rounded-2xl border border-line/70 bg-card/60 px-4 py-3 text-sm font-semibold text-ink">
                  Ajustes do contador (todos os campos)
                </summary>
                <FiscalCard
                  s={settings}
                  secrets={secrets}
                  section="padroes"
                  message={sp.fiscal === "salvo" ? "Padrões fiscais salvos." : undefined}
                />
              </details>
            </>
          )
        ))}

      {aba === "pendencias" && (
        <Card pad={false}>
          {pendencias.length === 0 ? (
            <Empty
              title="Nenhuma pendência fiscal"
              text="Todos os produtos ativos estão completos para emitir, com os padrões atuais da loja."
            />
          ) : (
            <>
              <p className="px-4 pt-4 text-sm text-muted">
                Produtos com fiscal incompleto
                {settings?.fiscalEnabled
                  ? " — a emissão é barrada antes de queimar número até completar."
                  : " (módulo desligado: completar é opcional, não trava o cadastro)."}{" "}
                Clique para abrir o produto já na aba Fiscal.
              </p>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>SKU</Th><Th>Produto</Th><Th>O que falta</Th><Th>Ação</Th>
                  </tr>
                </thead>
                <tbody>
                  {pendencias.map(({ product, issues }) => (
                    <tr key={product.id}>
                      <Td className="font-mono text-xs text-muted">{product.sku}</Td>
                      <Td className="font-medium text-ink">{product.name}</Td>
                      <Td>
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                          Fiscal incompleto: {issues.join(", ")}
                        </span>
                      </Td>
                      <Td>
                        <Link
                          href={`/estoque?edit=${product.id}&aba=fiscal`}
                          className="text-xs font-semibold text-brass hover:underline"
                        >
                          Completar na aba Fiscal
                        </Link>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
