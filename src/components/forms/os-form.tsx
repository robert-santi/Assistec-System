"use client";

import { createWorkOrder } from "@/lib/actions/orders";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { CONDITION_FIELDS, DAMAGE_FIELDS, DEVICE_TYPES, ORIGIN, PRIORITY } from "@/lib/constants";
import { useMemo, useState } from "react";

type Customer = { id: string; name: string; document: string };
type Device = {
  id: string;
  customerId: string;
  brand: string;
  model: string;
  type: string;
  imei: string | null;
};
type Tech = { id: string; name: string };

export function OsForm({
  customers,
  devices,
  techs,
}: {
  customers: Customer[];
  devices: Device[];
  techs: Tech[];
}) {
  const [customerId, setCustomerId] = useState(customers[0]?.id || "__new__");
  const [deviceId, setDeviceId] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const newCustomer = customerId === "__new__";
  const filtered = useMemo(
    () => devices.filter((d) => d.customerId === customerId),
    [devices, customerId]
  );
  const newDevice = newCustomer || deviceId === "__new__" || filtered.length === 0;

  const checklistJson = JSON.stringify(checks);

  return (
    <form action={createWorkOrder} className="grid gap-4 lg:grid-cols-3">
      <input type="hidden" name="conditionChecklist" value={checklistJson} />
      <Card className="lg:col-span-2 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cliente">
            <Select
              name="customerId"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setDeviceId("");
              }}
              required
            >
              <option value="__new__">+ Novo cliente</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.document}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Equipamento">
            {newCustomer ? (
              <>
                <input type="hidden" name="deviceId" value="__new__" />
                <Input value="Novo equipamento (preencha abaixo)" disabled />
              </>
            ) : (
              <Select
                name="deviceId"
                value={deviceId || (filtered[0]?.id ?? "__new__")}
                onChange={(e) => setDeviceId(e.target.value)}
                required
              >
                <option value="__new__">+ Novo equipamento</option>
                {filtered.map((d) => (
                  <option key={d.id} value={d.id}>
                    {DEVICE_TYPES[d.type as keyof typeof DEVICE_TYPES] || d.type} · {d.brand} {d.model}
                    {d.imei ? ` · ${d.imei}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        {newCustomer && (
          <div className="grid gap-4 rounded-xl border border-line bg-sidebar/40 p-4 sm:grid-cols-2">
            <p className="sm:col-span-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">
              Dados do novo cliente
            </p>
            <Field label="Tipo">
              <Select name="newCustomerType" defaultValue="PF">
                <option value="PF">Pessoa física</option>
                <option value="PJ">Pessoa jurídica</option>
              </Select>
            </Field>
            <Field label="Nome">
              <Input name="newCustomerName" required={newCustomer} placeholder="Nome completo" />
            </Field>
            <Field label="CPF / CNPJ">
              <Input name="newCustomerDocument" required={newCustomer} />
            </Field>
            <Field label="Telefone / WhatsApp">
              <Input name="newCustomerPhone" placeholder="(51) 9xxxx-xxxx" />
            </Field>
            <Field label="E-mail" className="sm:col-span-2">
              <Input name="newCustomerEmail" type="email" />
            </Field>
          </div>
        )}

        {newDevice && (
          <div className="grid gap-4 rounded-xl border border-line bg-sidebar/40 p-4 sm:grid-cols-2">
            <p className="sm:col-span-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">
              Dados do novo equipamento
            </p>
            <Field label="Tipo">
              <Select name="newDeviceType" defaultValue="CELULAR">
                {Object.entries(DEVICE_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cor">
              <Input name="newDeviceColor" />
            </Field>
            <Field label="Marca">
              <Input name="newDeviceBrand" required={newDevice} placeholder="Apple, Samsung…" />
            </Field>
            <Field label="Modelo">
              <Input name="newDeviceModel" required={newDevice} placeholder="iPhone 13, Galaxy S21…" />
            </Field>
            <Field label="IMEI">
              <Input name="newDeviceImei" />
            </Field>
            <Field label="Nº de série">
              <Input name="newDeviceSerial" />
            </Field>
            <Field label="Senha / PIN / padrão" className="sm:col-span-2">
              <Input name="newDeviceUnlock" />
            </Field>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Origem">
            <Select name="origin" defaultValue="BALCAO">
              {Object.entries(ORIGIN).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Prioridade">
            <Select name="priority" defaultValue="NORMAL">
              {Object.entries(PRIORITY).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Técnico">
            <Select name="technicianId">
              <option value="">Atribuir depois</option>
              {techs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Previsão de entrega">
            <Input type="datetime-local" name="estimatedReadyAt" />
          </Field>
          <Field label="Garantia (dias)">
            <Input type="number" name="warrantyDays" defaultValue={90} />
          </Field>
          <Field label="Acessórios recebidos">
            <Input name="accessoriesIn" placeholder="Capa, chip, carregador…" />
          </Field>
        </div>
        <Field label="Defeito relatado pelo cliente">
          <Textarea name="reportedIssue" required placeholder="Não liga, tela azul, não carrega…" />
        </Field>
        <Field label="Observações internas">
          <Textarea name="internalNotes" placeholder="Senha, combinados, recusa de orçamento anterior…" />
        </Field>
      </Card>

      <div className="space-y-4">
        <Card>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Checklist de entrada
          </p>
          <div className="mt-3 space-y-2">
            {CONDITION_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center justify-between text-sm">
                {f.label}
                <input
                  type="checkbox"
                  checked={!!checks[f.key]}
                  onChange={(e) => setChecks({ ...checks, [f.key]: e.target.checked })}
                />
              </label>
            ))}
          </div>
        </Card>
        <Card>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Avarias visíveis
          </p>
          <div className="mt-3 space-y-2">
            {DAMAGE_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center justify-between text-sm">
                {f.label}
                <input
                  type="checkbox"
                  checked={!!checks[f.key]}
                  onChange={(e) => setChecks({ ...checks, [f.key]: e.target.checked })}
                />
              </label>
            ))}
          </div>
        </Card>
        <Button className="w-full">Abrir ordem de serviço</Button>
      </div>
    </form>
  );
}
