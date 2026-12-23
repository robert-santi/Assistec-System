import { notFound } from "next/navigation";
import { PrintFormatButton } from "@/components/print-format-button";
import { prisma } from "@/lib/prisma";
import { Button, Card, PageHeader, Badge } from "@/components/ui";
import { money, dateTime, documentBr } from "@/lib/format";
import { cancelInvoice } from "@/lib/actions/invoices";
import { INVOICE_STATUS, INVOICE_TYPES } from "@/lib/constants";
import { guardArea } from "@/lib/actions/helpers";

export default async function NotaPage({ params }: { params: Promise<{ id: string }> }) {
  await guardArea("/notas");
  const { id } = await params;
  const n = await prisma.invoice.findUnique({
    where: { id },
    include: {
      customer: { select: { name: true, document: true } },
      items: true,
      workOrder: { select: { number: true } },
      payments: { select: { id: true } },
    },
  });
  if (!n) notFound();
  return (
    <div>
      <PageHeader
        kicker="Documento"
        title={n.number}
        subtitle={`${INVOICE_TYPES[n.type as keyof typeof INVOICE_TYPES]} · ${n.customer.name}`}
        actions={
          <>
            <Button href="/notas" variant="outline">Voltar</Button>
            <PrintFormatButton href={`/api/pdf/nota/${n.id}`} label="Imprimir" />
            {n.status !== "CANCELADA" && (
              <form action={cancelInvoice.bind(null, n.id)}>
                <Button variant="danger">Cancelar</Button>
              </form>
            )}
          </>
        }
      />
      <Badge color={n.status === "EMITIDA" ? "emerald" : "rose"}>
        {INVOICE_STATUS[n.status as keyof typeof INVOICE_STATUS]}
      </Badge>
      <Card className="mt-4">
        <p className="text-sm text-muted">
          {documentBr(n.customer.document)} · emitido {dateTime(n.issuedAt || n.createdAt)}
          {n.workOrder ? ` · ${n.workOrder.number}` : ""}
        </p>
        <ul className="mt-4 divide-y divide-line text-sm">
          {n.items.map((i) => (
            <li key={i.id} className="flex justify-between py-2">
              <span>
                {i.description} · {i.qty}×
              </span>
              <span>{money(i.qty * i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 text-sm">
          <p>Subtotal {money(n.subtotal)}</p>
          <p>Desconto {money(n.discount)}</p>
          <p>Impostos {money(n.tax)}</p>
          <p className="display mt-2 text-3xl">{money(n.total)}</p>
        </div>
      </Card>
    </div>
  );
}
