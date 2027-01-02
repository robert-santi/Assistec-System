import { Button, Card, Empty, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { PayBadge, PriorityBadge, StatusBadge } from "@/components/status-badge";
import { OsBoard } from "@/components/os-board";
import { prisma } from "@/lib/prisma";
import { dateTime, money } from "@/lib/format";
import { OS_STATUS, type OsStatus } from "@/lib/constants";
import Link from "next/link";
import { getBranchProfile } from "@/lib/branch-server";
import { branchStatusLabel } from "@/lib/branch";

export default async function OsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; view?: string }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.trim();
  const status = sp.status;
  const view = sp.view || "lista";
  const profile = await getBranchProfile();

  const where = {
    AND: [
      status ? { status } : {},
      q
        ? {
            OR: [
              { number: { contains: q } },
              { reportedIssue: { contains: q } },
              { customer: { name: { contains: q } } },
              { customer: { phone: { contains: q } } },
              { customer: { document: { contains: q } } },
              { device: { imei: { contains: q } } },
              { device: { serialNumber: { contains: q } } },
              { device: { model: { contains: q } } },
            ],
          }
        : {},
    ],
  };

  const orders = await prisma.workOrder.findMany({
    where,
    orderBy: { createdAt: "desc" },
    // Teto da lista: busca/filtro encontram o resto sem carregar tudo.
    take: 300,
    include: {
      customer: { select: { name: true } },
      device: { select: { brand: true, model: true } },
      technician: { select: { name: true } },
    },
  });

  return (
    <div>
      <PageHeader
        kicker="Operação"
        title={profile.osLabel}
        subtitle={profile.features.imei ? "Da abertura no balcão à entrega com garantia. Filtros, kanban e busca por IMEI." : `Acompanhe cada ${profile.osSingular.toLowerCase()} do início à entrega. Filtros e kanban.`}
        actions={<Button href="/os/nova">{profile.openOsLabel}</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          href="/os"
          className={`rounded-full px-3 py-1 text-xs font-semibold ${!status ? "bg-brass text-white" : "bg-paper-2 text-ink"}`}
        >
          Todas ({orders.length})
        </Link>
        {(Object.keys(OS_STATUS) as OsStatus[]).map((s) => (
          <Link
            key={s}
            href={`/os?status=${s}${view === "kanban" ? "&view=kanban" : ""}`}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${status === s ? "bg-brass text-white" : "bg-paper-2 text-ink"}`}
          >
            {branchStatusLabel(profile, s)}
          </Link>
        ))}
        <span className="ml-auto flex gap-2">
          <Button href="/os?view=lista" variant={view === "lista" ? "primary" : "outline"} size="sm">
            Lista
          </Button>
          <Button href="/os?view=kanban" variant={view === "kanban" ? "primary" : "outline"} size="sm">
            Kanban
          </Button>
        </span>
      </div>

      {view === "kanban" ? (
        <OsBoard
          branch={profile.id}
          items={orders.map((os) => ({
            id: os.id,
            number: os.number,
            status: os.status,
            priority: os.priority,
            customer: os.customer.name,
            device: `${os.device.brand} ${os.device.model}`,
            totalLabel: money(os.total),
          }))}
        />
      ) : (
        <Card pad={false}>
          {orders.length === 0 ? (
            <Empty
              title={`Nenhum ${profile.osSingular.toLowerCase()} encontrado`}
              text={`Abra o primeiro ${profile.osSingular.toLowerCase()} ou ajuste os filtros.`}
              action={<Button href="/os/nova">{profile.openOsLabel}</Button>}
            />
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <Th>{profile.osSingular}</Th>
                  <Th>{profile.customerSingular} / {profile.deviceSingular.toLowerCase()}</Th>
                  <Th>{profile.technicianLabel}</Th>
                  <Th>Status</Th>
                  <Th>Pagamento</Th>
                  <Th>Total</Th>
                  <Th>Abertura</Th>
                </tr>
              </thead>
              <tbody>
                {orders.map((os) => (
                  <tr key={os.id} className="hover:bg-paper/50">
                    <Td>
                      <Link href={`/os/${os.id}`} className="font-semibold text-ink hover:underline">
                        {os.number}
                      </Link>
                      <div className="mt-1">
                        <PriorityBadge priority={os.priority} />
                      </div>
                    </Td>
                    <Td>
                      <p>{os.customer.name}</p>
                      <p className="text-xs text-muted">
                        {os.device.brand} {os.device.model}
                      </p>
                    </Td>
                    <Td>{os.technician?.name || "—"}</Td>
                    <Td>
                      <StatusBadge status={os.status} branch={profile.id} />
                    </Td>
                    <Td>
                      <PayBadge status={os.paymentStatus} />
                    </Td>
                    <Td className="font-medium">{money(os.total)}</Td>
                    <Td className="text-muted">{dateTime(os.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      )}
    </div>
  );
}
