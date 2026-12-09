import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ensurePublicToken } from "@/lib/actions/helpers";
import { Card } from "@/components/ui";
import { Logo } from "@/components/logo";
import { OS_FLOW, OS_STATUS, DEVICE_TYPES, type OsStatus } from "@/lib/constants";
import { dateOnly, money, waLink } from "@/lib/format";
import Link from "next/link";

export default async function AcompanharOsPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const os = await prisma.workOrder.findUnique({
    where: { publicToken: token },
    include: {
      customer: { select: { name: true } },
      device: true,
      items: { select: { type: true, description: true, qty: true, unitPrice: true } },
    },
  });
  if (!os) notFound();
  await ensurePublicToken(os.id, os.publicToken);
  const settings = await prisma.settings.findUnique({ where: { id: "main" } });
  const wa = waLink(settings?.phone);

  const status = os.status as OsStatus;
  const meta = OS_STATUS[status];
  const firstName = os.customer.name.split(" ")[0];
  const cancelled = status === "CANCELADA";
  const step = OS_FLOW.includes(status) ? OS_FLOW.indexOf(status) : -1;

  const headline: Record<string, string> = {
    ABERTA: "Recebemos o aparelho",
    TRIAGEM: "Está na triagem",
    DIAGNOSTICO: "Em diagnóstico",
    AGUARDANDO_APROVACAO: "Aguardando sua aprovação",
    AGUARDANDO_PECA: "Aguardando peça",
    EM_REPARO: "Em reparo",
    CONTROLE_QUALIDADE: "Em conferência final",
    PRONTA: "Pronto para retirada / entrega",
    ENTREGUE: "Serviço entregue",
    GARANTIA: "Em garantia",
    CANCELADA: "OS cancelada",
  };

  return (
    <div className="mx-auto min-h-dvh max-w-lg px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <Logo light />
      <p className="mt-8 text-[11px] font-bold uppercase tracking-[0.22em] text-brass">{os.number}</p>
      <h1 className="display mt-2 text-3xl text-ink">{headline[status] || meta?.label}</h1>
      <p className="mt-2 text-sm text-muted">
        Olá, {firstName}. Acompanhe só esta OS — ninguém mais vê este link.
      </p>

      {!cancelled && step >= 0 && (
        <ol className="mt-6 space-y-2">
          {OS_FLOW.filter((s) => s !== "ENTREGUE" || status === "ENTREGUE" || step >= 7).map((s) => {
            const i = OS_FLOW.indexOf(s);
            const done = i <= step;
            const current = s === status;
            return (
              <li
                key={s}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm ${
                  current ? "border-brass bg-brass/10 font-semibold text-ink" : done ? "border-line text-ink" : "border-transparent text-muted"
                }`}
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${current ? "bg-brass" : done ? "bg-ok" : "bg-line"}`}
                />
                {OS_STATUS[s].label}
              </li>
            );
          })}
        </ol>
      )}

      <Card className="mt-6 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Aparelho</p>
        <p className="font-semibold">
          {os.device.brand} {os.device.model}
        </p>
        <p className="text-sm text-muted">
          {DEVICE_TYPES[os.device.type as keyof typeof DEVICE_TYPES] || os.device.type}
          {os.device.color ? ` · ${os.device.color}` : ""}
        </p>
        {os.device.imei && (
          <p className="text-xs text-muted">IMEI •••• {os.device.imei.slice(-4)}</p>
        )}
        {os.accessoriesIn && <p className="text-sm">Acessórios: {os.accessoriesIn}</p>}
        {os.estimatedReadyAt && (
          <p className="text-sm">Previsão: {dateOnly(os.estimatedReadyAt)}</p>
        )}
        {(status === "PRONTA" || status === "ENTREGUE") && (
          <p className="text-sm">Garantia do serviço: {os.warrantyDays} dias</p>
        )}
      </Card>

      <Card className="mt-4 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Serviço</p>
        <div>
          <p className="text-xs text-muted">Defeito informado</p>
          <p className="text-sm">{os.reportedIssue}</p>
        </div>
        {os.diagnosis && (
          <div>
            <p className="text-xs text-muted">Diagnóstico</p>
            <p className="text-sm">{os.diagnosis}</p>
          </div>
        )}
        {os.solution && (
          <div>
            <p className="text-xs text-muted">Serviço realizado</p>
            <p className="text-sm">{os.solution}</p>
          </div>
        )}
        {os.publicNotes && (
          <div>
            <p className="text-xs text-muted">Recado da oficina</p>
            <p className="text-sm">{os.publicNotes}</p>
          </div>
        )}
      </Card>

      {os.items.length > 0 && (
        <Card className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Orçamento</p>
          <ul className="mt-3 divide-y divide-line text-sm">
            {os.items.map((i, idx) => (
              <li key={idx} className="flex justify-between py-2">
                <span>
                  {i.description} · {i.qty}×
                </span>
                <span>{money(i.qty * i.unitPrice)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 display text-2xl">{money(os.total)}</p>
        </Card>
      )}

      {wa && (
        <a
          href={wa}
          className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl bg-ok text-sm font-semibold text-white"
        >
          Falar no WhatsApp
        </a>
      )}
      <Link href="/acompanhar" className="mt-4 block text-center text-xs text-muted hover:text-brass">
        Consultar outro código
      </Link>
    </div>
  );
}
