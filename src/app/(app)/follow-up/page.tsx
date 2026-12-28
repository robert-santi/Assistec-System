import { Card, PageHeader, TableWrap, Td, Th, Empty, Button } from "@/components/ui";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { FollowUpWa } from "@/components/follow-up-wa";
import { shopDisplayName } from "@/lib/tracking-sync";
import Link from "next/link";

function daysAgo(from: Date) {
  return Math.max(0, Math.floor((Date.now() - from.getTime()) / 86400000));
}

export default async function FollowUpPage() {
  const settings = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { tradeName: true, companyName: true },
  });
  const waiting = await prisma.workOrder.findMany({
    where: { status: "AGUARDANDO_APROVACAO" },
    orderBy: { updatedAt: "asc" },
    take: 200,
    include: {
      customer: { select: { name: true, phone: true, whatsapp: true } },
      device: { select: { brand: true, model: true } },
    },
  });

  const rows = [];
  for (const os of waiting) {
    rows.push({ os, days: daysAgo(os.updatedAt) });
  }

  return (
    <div>
      <PageHeader
        kicker="Comercial"
        title="Follow-up de orçamento"
        subtitle="OS paradas aguardando o cliente autorizar. Quanto mais dias, mais urgente cobrar."
      />
      <Card pad={false}>
        {rows.length === 0 ? (
          <Empty
            title="Nenhum orçamento parado"
            text="Quando uma OS for para 'Aguardando aprovação', ela aparece aqui."
            action={<Button href="/os">Ver OS</Button>}
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>OS</Th>
                <Th>Cliente</Th>
                <Th>Aparelho</Th>
                <Th>Parado</Th>
                <Th>Total</Th>
                <Th>Ação</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ os, days }) => (
                <tr key={os.id} className={days >= 3 ? "bg-rose-50/40" : ""}>
                  <Td>
                    <Link href={`/os/${os.id}`} className="font-semibold hover:underline">
                      {os.number}
                    </Link>
                  </Td>
                  <Td>{os.customer.name}</Td>
                  <Td className="text-sm">
                    {os.device.brand} {os.device.model}
                  </Td>
                  <Td className={days >= 3 ? "font-semibold text-danger" : ""}>
                    {days === 0 ? "hoje" : days === 1 ? "1 dia" : `${days} dias`}
                  </Td>
                  <Td>{money(os.total)}</Td>
                  <Td>
                    <FollowUpWa
                      phone={os.customer.whatsapp || os.customer.phone}
                      firstName={os.customer.name.split(" ")[0]}
                      number={os.number}
                      device={`${os.device.brand} ${os.device.model}`}
                      totalLabel={money(os.total)}
                      days={days}
                      shopName={shopDisplayName(settings?.tradeName, settings?.companyName)}
                    />
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
