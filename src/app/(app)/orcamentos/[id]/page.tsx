import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Button, Card, PageHeader } from "@/components/ui";
import { money, dateOnly } from "@/lib/format";
import { setQuoteStatus, convertQuoteToOrder } from "@/lib/actions/quotes";

export default async function OrcamentoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = await prisma.quote.findUnique({
    where: { id },
    include: { customer: true, device: true, items: true, workOrder: true },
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
            <Button href={`/api/pdf/orcamento/${q.id}`} variant="secondary">
              PDF
            </Button>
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
        {q.deviceId && (
          <form action={convertQuoteToOrder.bind(null, q.id)}>
            <Button size="sm">Converter em OS</Button>
          </form>
        )}
      </div>
      <Card>
        <ul className="divide-y divide-line text-sm">
          {q.items.map((i) => (
            <li key={i.id} className="flex justify-between py-2">
              <span>
                {i.type === "PECA" ? "Peça" : "Serviço"} · {i.description} · {i.qty}×
              </span>
              <span>{money(i.qty * i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">Desconto {money(q.discount)}</p>
        <p className="display text-3xl">{money(q.total)}</p>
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
