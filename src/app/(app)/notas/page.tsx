import { Button, Card, Empty, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { dateOnly, money } from "@/lib/format";
import { INVOICE_STATUS, INVOICE_TYPES } from "@/lib/constants";
import Link from "next/link";
import { guardArea } from "@/lib/actions/helpers";

export default async function NotasPage() {
  await guardArea("/notas");
  const invoices = await prisma.invoice.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      customer: { select: { name: true } },
      workOrder: { select: { number: true } },
    },
  });
  return (
    <div>
      <PageHeader
        kicker="Fiscal"
        title="Notas e recibos"
        subtitle="NFS-e de serviço, nota de venda e recibo — emissão, PDF e cancelamento."
        actions={<Button href="/notas/nova">Emitir documento</Button>}
      />
      <Card pad={false}>
        {invoices.length === 0 ? (
          <Empty title="Nenhuma nota" text="Emita a partir de uma OS ou avulsa." action={<Button href="/notas/nova">Emitir</Button>} />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Número</Th>
                <Th>Tipo</Th>
                <Th>Cliente</Th>
                <Th>OS</Th>
                <Th>Status</Th>
                <Th>Emissão</Th>
                <Th>Total</Th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((n) => (
                <tr key={n.id} className="hover:bg-paper/50">
                  <Td>
                    <Link href={`/notas/${n.id}`} className="font-semibold hover:underline">
                      {n.number}
                    </Link>
                  </Td>
                  <Td>{INVOICE_TYPES[n.type as keyof typeof INVOICE_TYPES] || n.type}</Td>
                  <Td>{n.customer.name}</Td>
                  <Td>{n.workOrder?.number || "—"}</Td>
                  <Td>
                    <Badge color={n.status === "EMITIDA" ? "emerald" : n.status === "CANCELADA" ? "rose" : "slate"}>
                      {INVOICE_STATUS[n.status as keyof typeof INVOICE_STATUS] || n.status}
                    </Badge>
                  </Td>
                  <Td>{dateOnly(n.issuedAt || n.createdAt)}</Td>
                  <Td>{money(n.total)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
