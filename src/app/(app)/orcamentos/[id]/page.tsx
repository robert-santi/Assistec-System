import { notFound } from "next/navigation";
import { PrintFormatButton } from "@/components/print-format-button";
import { prisma } from "@/lib/prisma";
import { Button, Card, PageHeader } from "@/components/ui";
import { money, dateOnly } from "@/lib/format";
import { setQuoteStatus, convertQuoteToOrder } from "@/lib/actions/quotes";

export default async function OrcamentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await prisma.quote.findUnique({
    where: { id },
    include: {
      customer: { select: { name: true } },
      device: { select: { brand: true, model: true } },
      items: true,
      workOrder: { select: { id: true, number: true } },
    },
  });
  if (!q) notFound();
  return (
    <div>
      <PageHeader
        kicker="Orçamento"
        title={q.number}
        subtitle={`${q.customer.name}${q.device ? ` · ${q.device.brand} ${q.device.model}` : ""} · válido até ${dateOnly(q.validUntil)}`}
        actions={
          <>
            <Button href="/orcamentos" variant="outline">
              Voltar
            </Button>
            <PrintFormatButton href={`/api/pdf/orcamento/${q.id}`} label="Imprimir" />
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <form action={setQuoteStatus.bind(null, q.id, "ENVIADO")}>
          <Button variant="outline" size="sm">Marcar enviado</Button>
        </form>
        <form action={setQuoteStatus.bind(null, q.id, "APROVADO")}>
          <Button variant="secondary" size="sm">Aprovado</Button>
        </form>
        <form action={setQuoteStatus.bind(null, q.id, "RECUSADO")}>
          <Button variant="danger" size="sm">Recusado</Button>
        </form>
        {q.workOrder ? (
          <Button href={`/os/${q.workOrder.id}`} size="sm">
            Ver OS {q.workOrder.number}
          </Button>
        ) : (
          q.status === "APROVADO" && (
            <form action={convertQuoteToOrder.bind(null, q.id)}>
              <Button size="sm">Converter em OS</Button>
            </form>
          )
        )}
      </div>
      <Card>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Itens</p>
          <span className="rounded-full bg-brass/10 px-2.5 py-0.5 text-[11px] font-semibold text-brass ring-1 ring-inset ring-brass/25">
            {q.status}
          </span>
        </div>
        <ul className="divide-y divide-line/60 text-sm">
          {q.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-2.5">
              <span>
                {i.type === "PECA" ? "Peça" : "Serviço"} · {i.description} · {i.qty}×
              </span>
              <span className="tnum font-medium">{money(i.qty * i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <p className="tnum mt-4 text-sm text-muted">Desconto {money(q.discount)}</p>
        <p className="display tnum mt-1 text-3xl">{money(q.total)}</p>
        {q.notes && <p className="mt-3 text-sm text-muted">{q.notes}</p>}
        {q.workOrder && (
          <p className="mt-3 text-sm">
            Vinculado à <a className="text-brass underline" href={`/os/${q.workOrder.id}`}>{q.workOrder.number}</a>
          </p>
        )}
      </Card>
    </div>
  );
}
