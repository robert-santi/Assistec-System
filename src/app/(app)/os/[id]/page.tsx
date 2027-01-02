import { OsChecklistSignature } from "@/components/os-checklist-signature";
import { notFound } from "next/navigation";
import { AutoPrint, PrintFormatButton } from "@/components/print-format-button";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Button, Card, PageHeader } from "@/components/ui";
import { PayBadge, PriorityBadge, StatusBadge } from "@/components/status-badge";
import {
  AddInternalPartForm,
  AddItemForm,
  IssueInvoiceButton,
  OsMetaForm,
  PaymentForm,
  RemoveItemButton,
  StatusPipeline,
} from "@/components/forms/os-detail";
import { CONDITION_FIELDS, DAMAGE_FIELDS, DEVICE_TYPES } from "@/lib/constants";
import { dateTime, documentBr, money, phone, waLink } from "@/lib/format";

import { OsPhotos } from "@/components/os-photos";
import { NotifyCustomer } from "@/components/notify-customer";
import { ShareOsLink } from "@/components/share-os";
import { issueOsNfse, issueOsNfce } from "@/lib/actions/fiscal";
import { FiscalIssueButton } from "@/components/fiscal-issue-button";
import { ensurePublicToken } from "@/lib/actions/helpers";
import {
  hasTrackingLicense,
  shopDisplayName,
  trackingUrl,
} from "@/lib/tracking-sync";
import { getSession } from "@/lib/auth";
import { hasCompletoPlan } from "@/lib/license";
import { PlanLockedCard } from "@/components/plan-lock";
import { canSeeFinance } from "@/lib/permissions";
import { profitOf } from "@/lib/metrics";
import { branchProfile } from "@/lib/branch";

export default async function OsDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ avisar?: string; imprimir?: string }>;
}) {
  const { id } = await params;
  const { avisar, imprimir } = await searchParams;
  const session = await getSession();
  const me = session
    ? await prisma.user.findUnique({
        where: { id: session.id },
        select: { role: true },
      })
    : null;
  const canFinance = canSeeFinance(me?.role || "");
  const showInvoice = canFinance;
  const os = await prisma.workOrder.findUnique({
    where: { id },
    include: {
      customer: {
        select: { id: true, name: true, document: true, phone: true, whatsapp: true, email: true },
      },
      // unlockCode só deste aparelho: a tela do detalhe mostra Senha/PIN
      // para o funcionário logado de propósito.
      device: {
        select: {
          id: true, brand: true, model: true, type: true, color: true,
          imei: true, serialNumber: true, unlockCode: true,
        },
      },
      technician: { select: { id: true, name: true } },
      attendant: { select: { id: true, name: true } },
      items: true,
      events: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
      payments: {
        orderBy: { paidAt: "desc" },
        include: { user: { select: { id: true, name: true } } },
      },
      invoices: { select: { id: true, number: true } },
      quotes: { select: { id: true, number: true } },
      photos: { select: { id: true, kind: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!os) notFound();

  const [techs, products, services, settings] = await Promise.all([
    prisma.user.findMany({
      where: { role: "TECNICO", active: true },
      select: { id: true, name: true },
    }),
    prisma.product.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, salePrice: true, stock: true },
    }),
    prisma.service.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, defaultPrice: true },
    }),
    prisma.settings.findUnique({
      where: { id: "main" },
      select: { googleReviewUrl: true, tradeName: true, companyName: true, branch: true },
    }),
  ]);

  const profile = branchProfile(settings?.branch);
  const paid = os.payments.filter((p) => p.status === "PAGO").reduce((s, p) => s + p.amount, 0);
  // Lucro/margem só para quem pode ver financeiro: sem o papel, o
  // custo nem é calculado nem vai para a tela.
  const osProfit = canFinance ? profitOf(os.total, os.items) : null;
  const balance = Math.max(0, os.total - paid);
  let checklist: Record<string, boolean> = {};
  try {
    checklist = os.conditionChecklist ? JSON.parse(os.conditionChecklist) : {};
  } catch {
    checklist = {};
  }
  const wa = waLink(
    os.customer.whatsapp || os.customer.phone,
    `Olá ${os.customer.name.split(" ")[0]}, aqui é da Assistec System. Sobre a ${os.number} (${os.device.brand} ${os.device.model}).`
  );
  // Acompanhar OS: garante o token público (OS antigas podem não ter) e
  // monta o link do cliente. O espelho na nuvem é automático.
  const publicToken = await ensurePublicToken(os.id, os.publicToken);

  return (
    <div>
      <PageHeader
        kicker={profile.osSingular}
        title={os.number}
        subtitle={`${os.customer.name} · ${os.device.brand} ${os.device.model}`}
        actions={
          <>
            <Button href="/os" variant="outline">
              Voltar
            </Button>
            <PrintFormatButton href={`/api/pdf/os/${os.id}`} label={`Imprimir ${profile.osSingular}`} />
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center rounded-xl bg-ok px-4 text-sm font-medium text-white"
              >
                WhatsApp
              </a>
            )}
          </>
        }
      />

      {imprimir && ["a4", "80", "58"].includes(imprimir) && (
        <AutoPrint href={`/api/pdf/os/${os.id}?format=${imprimir}`} />
      )}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <StatusBadge status={os.status} branch={profile.id} />
        <PriorityBadge priority={os.priority} />
        <PayBadge status={os.paymentStatus} />
        <span className="text-xs text-muted">Abertura {dateTime(os.createdAt)}</span>
        {os.notifiedAt ? (
          <span className="text-xs font-medium text-ok">
            {profile.customerSingular} avisado em {dateTime(os.notifiedAt)}
          </span>
        ) : os.status === "PRONTA" ? (
          <span className="text-xs font-medium text-warn">
            {profile.statusLabels.PRONTA} — {profile.customerSingular.toLowerCase()} ainda não avisado
          </span>
        ) : null}
      </div>
      <Card className="mb-5">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Pipeline
        </p>
        <StatusPipeline id={os.id} current={os.status} branch={profile.id} />
        <div className="mt-4">
          <NotifyCustomer
            phone={os.customer.whatsapp || os.customer.phone}
            firstName={os.customer.name.split(" ")[0]}
            number={os.number}
            device={`${os.device.brand} ${os.device.model}`}
            status={os.status}
            highlight={avisar === "1"}
            reviewUrl={settings?.googleReviewUrl || ""}
            shopName={shopDisplayName(settings?.tradeName, settings?.companyName)}
            branch={profile.id}
          />
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <OsPhotos workOrderId={os.id} photos={os.photos} />
          </Card>
          <Card>
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              {profile.id === "ASSISTENCIA" ? "Dados técnicos" : "Detalhes"}
            </p>
            <OsMetaForm
              os={{
                id: os.id,
                reportedIssue: os.reportedIssue,
                diagnosis: os.diagnosis,
                solution: os.solution,
                internalNotes: os.internalNotes,
                publicNotes: os.publicNotes,
                accessoriesIn: os.accessoriesIn,
                technicianId: os.technicianId,
                priority: os.priority,
                origin: os.origin,
                warrantyDays: os.warrantyDays,
                discount: os.discount,
                estimatedReadyAt: os.estimatedReadyAt,
              }}
              techs={techs}
              branch={profile.id}
            />
          </Card>

          <Card>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Serviço faturável
            </p>
            <p className="mb-4 text-xs text-muted">
              É isto que vai para o {profile.customerSingular.toLowerCase()} e para a nota: o {profile.osSingular.toLowerCase()} fatura o
              serviço inteiro.
            </p>
            <ul className="mb-4 divide-y divide-line">
              {os.items.filter((i) => i.type !== "PECA_INTERNA").length === 0 && (
                <li className="py-2 text-sm text-muted">Nenhum serviço ainda.</li>
              )}
              {os.items
                .filter((i) => i.type !== "PECA_INTERNA")
                .map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div>
                    <p className="font-medium">
                      {item.type === "PECA" ? (profile.id === "ASSISTENCIA" ? "Peça vendida separada" : "Item vendido separado") : "Serviço"} · {item.description}
                    </p>
                    <p className="text-xs text-muted">
                      {item.qty} × {money(item.unitPrice)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">{money(item.qty * item.unitPrice)}</span>
                    <RemoveItemButton id={item.id} />
                  </div>
                </li>
              ))}
            </ul>
            <AddItemForm workOrderId={os.id} products={products} services={services} branch={profile.id} />
            <div className="mt-6 rounded-2xl border border-dashed border-line p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                {profile.id === "ASSISTENCIA" ? "Peças internas — só baixa e custo" : "Material interno — só baixa e custo"}
              </p>
              <p className="mb-3 mt-1 text-xs text-muted">
                Vinculado só para controle interno. Nunca aparece na
                nota, no impresso do {profile.customerSingular.toLowerCase()} nem como venda.
              </p>
              <ul className="mb-4 divide-y divide-line">
                {os.items.filter((i) => i.type === "PECA_INTERNA").length === 0 && (
                  <li className="py-2 text-sm text-muted">Nenhum material interno vinculado.</li>
                )}
                {os.items
                  .filter((i) => i.type === "PECA_INTERNA")
                  .map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <div>
                        <p className="font-medium">
                          {item.description}
                          {item.isWarranty && (
                            <span className="ml-2 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                              garantia
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted">
                          {item.qty}
                          {canFinance ? ` × custo ${money(item.cost)}` : ""} ·{" "}
                          {item.stockDeducted
                            ? "baixa feita"
                            : "baixa ao concluir/entregar"}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        {canFinance && (
                          <span className="font-semibold text-muted">
                            custo {money(item.qty * item.cost)}
                          </span>
                        )}
                        <RemoveItemButton id={item.id} />
                      </div>
                    </li>
                  ))}
              </ul>
              <AddInternalPartForm workOrderId={os.id} products={products} branch={profile.id} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4 text-sm sm:grid-cols-4">
              <div>
                <p className="text-xs text-muted">Mão de obra</p>
                <p className="font-semibold">{money(os.laborTotal)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">{profile.id === "ASSISTENCIA" ? "Peças vendidas separadas" : "Itens vendidos separados"}</p>
                <p className="font-semibold">{money(os.partsTotal)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Desconto</p>
                <p className="font-semibold">{money(os.discount)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Total</p>
                <p className="display text-2xl">{money(os.total)}</p>
              </div>
            </div>
          </Card>

          <Card>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Linha do tempo
            </p>
            <ol className="space-y-3">
              {os.events.map((e) => (
                <li key={e.id} className="border-l-2 border-brass/40 pl-3 text-sm">
                  <p className="font-medium">{e.message}</p>
                  <p className="text-xs text-muted">
                    {e.user?.name || "não registrado"} · {dateTime(e.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          {profile.features.tracking && (
          <Card>
            <ShareOsLink
              url={trackingUrl(publicToken)}
              number={os.number}
              customerFirstName={os.customer.name.split(" ")[0]}
              device={`${os.device.brand} ${os.device.model}`}
              phone={os.customer.whatsapp || os.customer.phone}
              shopName={shopDisplayName(settings?.tradeName, settings?.companyName)}
              hasLicense={hasTrackingLicense()}
              planLocked={!hasCompletoPlan()}
              osId={os.id}
              trackingEmailStatus={os.trackingEmailStatus}
              trackingEmailError={os.trackingEmailError}
              customerEmail={os.customer.email}
            />
          </Card>
          )}
          <Card>
            {!hasCompletoPlan() ? (
              <PlanLockedCard
                title="Nota fiscal"
                description={`Emitir NFS-e do serviço direto do programa faz parte do plano Completo.`}
              />
            ) : (
              <>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Nota fiscal</p>
            <div className="flex flex-wrap gap-2">
              <FiscalIssueButton
                label="Emitir NFS-e (serviço)"
                action={issueOsNfse.bind(null, os.id)}
                customerName={os.customer.name}
                customerDocument={os.customer.document}
              />
              <FiscalIssueButton
                label={profile.id === "ASSISTENCIA" ? "Emitir NFC-e (peça separada)" : "Emitir NFC-e (item separado)"}
                action={issueOsNfce.bind(null, os.id)}
                customerName={os.customer.name}
                customerDocument={os.customer.document}
              />
            </div>
            <p className="mt-2 text-xs text-muted">O serviço inteiro vai na NFS-e; material interno não vai para nota. Acompanhe na Área Fiscal.</p>
              </>
            )}
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{profile.customerSingular}</p>
            <Link href={`/clientes/${os.customer.id}`} className="mt-2 block font-semibold hover:underline">
              {os.customer.name}
            </Link>
            <p className="text-sm text-muted">{documentBr(os.customer.document)}</p>
            <p className="text-sm">{phone(os.customer.phone)}</p>
            <p className="text-sm">{os.customer.email}</p>
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              {profile.deviceSingular}
            </p>
            <p className="mt-2 font-semibold">
              {os.device.brand} {os.device.model}
            </p>
            <p className="text-sm text-muted">
              {profile.features.deviceCondition ? (DEVICE_TYPES[os.device.type as keyof typeof DEVICE_TYPES] || os.device.type) : ""}
              {os.device.color ? ` · ${os.device.color}` : ""}
            </p>
            {profile.features.imei && <p className="mt-2 text-xs text-muted">IMEI {os.device.imei || "—"}</p>}
            {profile.features.imei && <p className="text-xs text-muted">S/N {os.device.serialNumber || "—"}</p>}
            {profile.features.devicePassword && os.device.unlockCode && (
              <p className="mt-2 rounded-lg bg-paper-2 px-2 py-1 text-xs">
                Senha/PIN:{" "}
                <strong>
                  {os.device.unlockCode.startsWith("PADRAO:")
                    ? `padrão de bolinhas ${os.device.unlockCode.slice(7).split("-").join(" → ")}`
                    : os.device.unlockCode}
                </strong>
              </p>
            )}
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Checklist de entrada
            </p>
            <ul className="mt-2 grid grid-cols-1 gap-1 text-xs">
              {(profile.features.deviceCondition ? [...CONDITION_FIELDS, ...DAMAGE_FIELDS] : profile.checklist.map((label) => ({ key: label, label }))).map((f) => (
                <li key={f.key} className="flex justify-between">
                  <span>{f.label}</span>
                  <span className={checklist[f.key] ? "font-semibold text-ok" : "text-muted"}>
                    {checklist[f.key] ? "sim" : "não"}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <OsChecklistSignature osId={os.id}
              initial={(() => { try { return JSON.parse(os.checklistJson || "{}"); } catch { return {}; } })()}
              signatureData={os.signatureData}
              signedAt={os.signedAt ? dateTime(os.signedAt) : null} branch={profile.id} />
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Financeiro</p>
            <p className="display mt-2 text-3xl">{money(os.total)}</p>
            <p className="text-sm text-muted">
              Pago {money(paid)} · saldo {money(balance)}
            </p>
            {osProfit && (
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl border border-line/70 bg-paper-2/60 p-3 text-center">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Custo interno</p>
                  <p className="tnum font-bold">{money(osProfit.cost)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Lucro</p>
                  <p className={`tnum font-bold ${osProfit.profit < 0 ? "text-danger" : "text-ok"}`}>
                    {money(osProfit.profit)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Margem</p>
                  <p className="tnum font-bold">
                    {osProfit.margin === null ? "—" : `${osProfit.margin.toFixed(0)}%`}
                  </p>
                </div>
                <p className="col-span-3 text-[11px] text-muted">
                  Total − custo (material interno + itens com custo). Só financeiro vê; não vai para impresso nem para o {profile.customerSingular.toLowerCase()}.
                </p>
              </div>
            )}
            <div className="mt-4">
              <PaymentForm workOrderId={os.id} customerId={os.customerId} balance={balance} />
            </div>
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {os.payments.map((p) => (
                <li key={p.id}>
                  {dateTime(p.paidAt)} · {p.method} · {money(p.amount)}
                  {p.user ? ` · recebido por ${p.user.name}` : ""}
                </li>
              ))}
            </ul>
            {showInvoice && (
            <div className="mt-4 space-y-2">
              <IssueInvoiceButton workOrderId={os.id} />
              {os.invoices.map((inv) => (
                <Link key={inv.id} href={`/notas/${inv.id}`} className="block text-xs text-brass hover:underline">
                  Nota {inv.number}
                </Link>
              ))}
            </div>
            )}
          </Card>
          <Card>
            <p className="text-xs text-muted">
              Aberto por {os.attendant?.name || "não registrado"}
              {os.estimatedReadyAt ? ` · previsão ${dateTime(os.estimatedReadyAt)}` : ""}
              {os.warrantyDays ? ` · garantia ${os.warrantyDays} dias` : ""}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
