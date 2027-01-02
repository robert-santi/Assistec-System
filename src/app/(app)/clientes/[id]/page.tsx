import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Button, Card, Field, Input, PageHeader, Badge } from "@/components/ui";
import { setCreditLimit } from "@/lib/actions/fase2";
import { CustomerForm, DeviceForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { deleteCustomer, setCustomerActive } from "@/lib/actions/customers";
import { deleteDevice, setDeviceActive } from "@/lib/actions/devices";
import { StatusBadge } from "@/components/status-badge";
import { dateTime, documentBr, money, phone, waLink } from "@/lib/format";
import { DEVICE_TYPES } from "@/lib/constants";
import { getBranchProfile } from "@/lib/branch-server";

export default async function ClientePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await prisma.customer.findUnique({
    where: { id },
    include: {
      devices: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true, type: true, brand: true, model: true, imei: true,
          serialNumber: true, active: true,
        },
      },
      workOrders: {
        orderBy: { createdAt: "desc" },
        select: { id: true, number: true, status: true },
      },
      payments: {
        orderBy: { paidAt: "desc" },
        take: 8,
        select: { id: true, paidAt: true, method: true, amount: true },
      },
    },
  });
  if (!c) notFound();
  const profile = await getBranchProfile();
  const wa = waLink(c.whatsapp || c.phone);
  const customers = [{ id: c.id, name: c.name }];
  return (
    <div>
      <PageHeader
        kicker={profile.customerSingular}
        title={c.name}
        subtitle={`${c.type === "PJ" ? "PJ" : "PF"} · ${documentBr(c.document)} · ${phone(c.phone)}`}
        actions={
          <>
            <Button href="/clientes" variant="outline">
              Voltar
            </Button>
            {wa && (
              <a href={wa} className="inline-flex h-10 items-center rounded-xl bg-ok px-4 text-sm text-white" target="_blank">
                WhatsApp
              </a>
            )}
            <Button href={`/os/nova`}>{profile.newOsLabel}</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {!c.active && <Badge color="zinc">Inativo</Badge>}
        <RecordActions
          active={c.active}
          inactivate={setCustomerActive.bind(null, c.id, false)}
          activate={setCustomerActive.bind(null, c.id, true)}
          destroy={deleteCustomer.bind(null, c.id)}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 rounded-[18px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-5 shadow-[var(--card-shadow)]">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ok/15 text-[22px]">💵</span>
          <div>
            <p className="font-bold">Crediário</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">Limite pra vender em aberto pra este {profile.customerSingular.toLowerCase()}. Passando do limite, a venda grava e o sistema avisa.</p>
          </div>
          <b className="tnum ml-auto shrink-0 text-xl">{c.creditLimit > 0 ? money(c.creditLimit) : "sem trava"}</b>
        </div>
        <form action={setCreditLimit.bind(null, c.id)} className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Limite de crediário (R$, 0 = sem trava)">
            <Input name="creditLimit" type="number" step="0.01" defaultValue={c.creditLimit} className="max-w-44" />
          </Field>
          <Button type="submit">Salvar limite</Button>
        </form>
      </div>
      <CustomerForm customer={c} branch={profile.id} />
        </Card>
        <div className="space-y-4">
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Resumo</p>
            <p className="mt-2 text-sm">{c.email || "sem e-mail"}</p>
            <p className="text-sm text-muted">
              {[c.street, c.number, c.neighborhood, c.city, c.state].filter(Boolean).join(" · ") || "sem endereço"}
            </p>
            <p className="mt-2 text-sm">
              {c.devices.length} {profile.deviceLabel.toLowerCase()} · {c.workOrders.length} {profile.osLabel.toLowerCase()}
            </p>
          </Card>
          <Card>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Últimos pagamentos</p>
            <ul className="mt-2 space-y-1 text-sm">
              {c.payments.length === 0 && <li className="text-muted">Nenhum</li>}
              {c.payments.map((p) => (
                <li key={p.id}>
                  {dateTime(p.paidAt)} · {p.method} · {money(p.amount)}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{profile.deviceLabel}</p>
          <ul className="mb-4 divide-y divide-line text-sm">
            {c.devices.map((d) => (
              <li key={d.id} className="py-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {d.brand} {d.model} {!d.active && <span className="text-xs text-muted">(inativo)</span>}
                    </p>
                    <p className="text-xs text-muted">
                      {profile.features.imei ? `${DEVICE_TYPES[d.type as keyof typeof DEVICE_TYPES]} · IMEI ${d.imei || "—"} · S/N ${d.serialNumber || "—"}` : profile.deviceSingular}
                    </p>
                    <a href={`/equipamentos?edit=${d.id}`} className="text-xs text-brass hover:underline">
                      Editar
                    </a>
                  </div>
                  <RecordActions
                    active={d.active}
                    inactivate={setDeviceActive.bind(null, d.id, false)}
                    activate={setDeviceActive.bind(null, d.id, true)}
                    destroy={deleteDevice.bind(null, d.id)}
                  />
                </div>
              </li>
            ))}
          </ul>
          <DeviceForm customers={customers} presetCustomerId={c.id} branch={profile.id} />
        </Card>
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Histórico de {profile.osLabel.toLowerCase()}</p>
          <ul className="divide-y divide-line">
            {c.workOrders.map((os) => (
              <li key={os.id} className="flex items-center justify-between py-2 text-sm">
                <Link href={`/os/${os.id}`} className="font-medium hover:underline">
                  {os.number}
                </Link>
                <StatusBadge status={os.status} branch={profile.id} />
              </li>
            ))}
            {c.workOrders.length === 0 && <li className="text-sm text-muted">Nada por aqui.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
