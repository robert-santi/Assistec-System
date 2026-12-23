import { Button, Card, Empty, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { dateOnly, money } from "@/lib/format";
import { QUOTE_STATUS } from "@/lib/constants";
import Link from "next/link";

export default async function OrcamentosPage() {
  const quotes = await prisma.quote.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      customer: { select: { name: true } },
      device: { select: { brand: true, model: true } },
    },
  });
  return (
    <div>
      <PageHeader
        kicker="Comercial"
        title="Orçamentos"
        subtitle="Propostas com validade, aprovação e conversão em OS."
        actions={<Button href="/orcamentos/novo">Novo orçamento</Button>}
      />
      <Card pad={false}>
        {quotes.length === 0 ? (
          <Empty title="Nenhum orçamento" text="Monte uma proposta para o cliente." action={<Button href="/orcamentos/novo">Criar</Button>} />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Número</Th>
                <Th>Cliente</Th>
                <Th>Equipamento</Th>
                <Th>Status</Th>
                <Th>Validade</Th>
                <Th>Total</Th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => (
                <tr key={q.id} className="hover:bg-paper/50">
                  <Td>
                    <Link href={`/orcamentos/${q.id}`} className="font-semibold hover:underline">
                      {q.number}
                    </Link>
                  </Td>
                  <Td>{q.customer.name}</Td>
                  <Td>{q.device ? `${q.device.brand} ${q.device.model}` : "—"}</Td>
                  <Td>
                    <Badge color={q.status === "APROVADO" ? "emerald" : q.status === "RECUSADO" ? "rose" : "amber"}>
                      {QUOTE_STATUS[q.status as keyof typeof QUOTE_STATUS] || q.status}
                    </Badge>
                  </Td>
                  <Td>{dateOnly(q.validUntil)}</Td>
                  <Td>{money(q.total)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
