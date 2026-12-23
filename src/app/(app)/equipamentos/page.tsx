import { Button, Card, Empty, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { DeviceForm } from "@/components/forms/simple-forms";
import { prisma } from "@/lib/prisma";
import { DEVICE_TYPES } from "@/lib/constants";
import Link from "next/link";

import { RecordActions } from "@/components/record-actions";
import { deleteDevice, setDeviceActive } from "@/lib/actions/devices";

export default async function EquipamentosPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { edit } = await searchParams;
  const [devices, customers, editing] = await Promise.all([
    prisma.device.findMany({
      orderBy: { createdAt: "desc" },
      take: 300,
      // Sem unlockCode na lista: senha de desbloqueio de todos os
      // aparelhos não vai para a tela; só o aparelho em edição (abaixo).
      select: {
        id: true, customerId: true, type: true, brand: true, model: true,
        color: true, imei: true, serialNumber: true, active: true,
        customer: { select: { name: true } },
        _count: { select: { workOrders: true } },
      },
    }),
    prisma.customer.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    edit
      ? prisma.device.findUnique({
          where: { id: edit },
          select: {
            id: true, customerId: true, type: true, brand: true, model: true,
            color: true, imei: true, imei2: true, serialNumber: true,
            storage: true, ram: true, osVersion: true, unlockCode: true,
            accessories: true, notes: true,
          },
        })
      : Promise.resolve(null),
  ]);
  return (
    <div>
      <PageHeader
        kicker="Cadastros"
        title="Equipamentos"
        subtitle="Celulares, notebooks e demais aparelhos com IMEI, série e senha de desbloqueio."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" pad={false}>
          {devices.length === 0 ? (
            <Empty title="Nenhum equipamento" text="Cadastre o aparelho na ficha do cliente ou ao lado." />
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Aparelho</Th>
                  <Th>Cliente</Th>
                  <Th>IMEI / Série</Th>
                  <Th>OS</Th>
                  <Th>Ações</Th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id} className={`hover:bg-paper/50 ${!d.active ? "opacity-60" : ""}`}>
                    <Td>
                      <p className="font-medium">
                        {d.brand} {d.model}
                      </p>
                      <p className="text-xs text-muted">
                        {DEVICE_TYPES[d.type as keyof typeof DEVICE_TYPES]} {d.color || ""}
                      </p>
                    </Td>
                    <Td>
                      <Link href={`/clientes/${d.customerId}`} className="hover:underline">
                        {d.customer.name}
                      </Link>
                    </Td>
                    <Td className="text-xs">
                      {d.imei || "—"}
                      <p className="text-muted">{d.serialNumber}</p>
                    </Td>
                    <Td>{d._count.workOrders}</Td>
                    <Td>
                      <div className="space-y-2">
                        <Link href={`/equipamentos?edit=${d.id}`} className="text-xs font-semibold text-brass hover:underline">
                          Editar
                        </Link>
                        <RecordActions
                          active={d.active}
                          inactivate={setDeviceActive.bind(null, d.id, false)}
                          activate={setDeviceActive.bind(null, d.id, true)}
                          destroy={deleteDevice.bind(null, d.id)}
                        />
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            {editing ? "Editar equipamento" : "Novo equipamento"}
          </p>
          {customers.length === 0 ? (
            <p className="text-sm text-muted">
              Cadastre um cliente antes. <Button href="/clientes/novo" size="sm">Cliente</Button>
            </p>
          ) : (
            <DeviceForm customers={customers} device={editing ?? undefined} />
          )}
          {editing && (
            <Link href="/equipamentos" className="mt-2 inline-block text-xs text-brass underline">
              Cancelar edição
            </Link>
          )}
        </Card>
      </div>
    </div>
  );
}
