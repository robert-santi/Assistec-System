"use client";

import { createWorkOrder } from "@/lib/actions/orders";
import { Button, Card, CheckRow, Field, Input, Select, Textarea } from "@/components/ui";
import { CONDITION_FIELDS, DAMAGE_FIELDS, DEVICE_TYPES, ORIGIN, PRIORITY } from "@/lib/constants";
import { useMemo, useState } from "react";
import { branchProfile } from "@/lib/branch";
import { Picker } from "@/components/picker";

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
  branch,
}: {
  customers: Customer[];
  devices: Device[];
  techs: Tech[];
  branch?: string;
}) {
  const profile = branchProfile(branch);
  const pet = profile.id === "PETSHOP";
  const brandLabel = pet ? "Nome do pet" : profile.id === "SERRALHERIA" ? "Local" : profile.id === "FERRAGEM" ? "Item" : "Marca";
  const modelLabel = pet ? "Raça / porte" : profile.id === "ASSISTENCIA" ? "Modelo" : "Medidas / detalhes";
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
          <Field label={profile.customerSingular}>
            <Picker
              name="customerId"
              value={customerId}
              onChange={(id) => {
                setCustomerId(id);
                setDeviceId("");
              }}
              newLabel={`Novo ${profile.customerSingular.toLowerCase()}`}
              searchPlaceholder={`Buscar ${profile.customerSingular.toLowerCase()} por nome ou documento…`}
              options={customers.map((c) => ({
                id: c.id,
                title: c.name,
                subtitle: c.document,
              }))}
            />
          </Field>
          <Field label={profile.deviceSingular}>
            {newCustomer ? (
              <>
                <input type="hidden" name="deviceId" value="__new__" />
                <Input value={`Novo ${profile.deviceSingular.toLowerCase()} (preencha abaixo)`} disabled />
              </>
            ) : (
              <Picker
                name="deviceId"
                value={deviceId || (filtered[0]?.id ?? "__new__")}
                onChange={setDeviceId}
                newLabel={`Novo ${profile.deviceSingular.toLowerCase()}`}
                searchPlaceholder={`Buscar ${profile.deviceSingular.toLowerCase()}…`}
                emptyText={`Nenhum ${profile.deviceSingular.toLowerCase()} cadastrado — use o novo acima.`}
                options={filtered.map((d) => ({
                  id: d.id,
                  icon: profile.icon,
                  title: `${d.brand} ${d.model}`,
                  subtitle: [
                    profile.features.deviceCondition
                      ? DEVICE_TYPES[d.type as keyof typeof DEVICE_TYPES] || d.type
                      : "",
                    profile.features.imei && d.imei ? `IMEI ${d.imei}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · "),
                }))}
              />
            )}
          </Field>
        </div>

        {newCustomer && (
          <div className="grid gap-4 rounded-[18px] border border-line bg-sidebar/40 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] sm:grid-cols-2 sm:p-5">
            <p className="sm:col-span-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">
              Dados do novo {profile.customerSingular.toLowerCase()}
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
          <div className="grid gap-4 rounded-[18px] border border-line bg-sidebar/40 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] sm:grid-cols-2 sm:p-5">
            <p className="sm:col-span-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-brass">
              Dados do novo {profile.deviceSingular.toLowerCase()}
            </p>
            {profile.features.deviceCondition && (
            <Field label="Tipo">
              <Select name="newDeviceType" defaultValue="CELULAR">
                {Object.entries(DEVICE_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            )}
            <Field label={pet ? "Cor do pelo" : "Cor"}>
              <Input name="newDeviceColor" />
            </Field>
            <Field label={brandLabel}>
              <Input name="newDeviceBrand" required={newDevice} placeholder={profile.id === "ASSISTENCIA" ? "Apple, Samsung…" : ""} />
            </Field>
            <Field label={modelLabel}>
              <Input name="newDeviceModel" required={newDevice} placeholder={profile.id === "ASSISTENCIA" ? "iPhone 13, Galaxy S21…" : ""} />
            </Field>
            {profile.features.imei && (
              <Field label="IMEI">
                <Input name="newDeviceImei" />
              </Field>
            )}
            {profile.features.imei && (
              <Field label="Nº de série">
                <Input name="newDeviceSerial" />
              </Field>
            )}
            {profile.features.devicePassword && (
              <Field label="Senha / PIN / padrão" className="sm:col-span-2">
                <Input name="newDeviceUnlock" />
              </Field>
            )}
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
          <Field label={profile.technicianLabel}>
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
          <Field label={profile.id === "ASSISTENCIA" ? "Acessórios recebidos" : "Itens recebidos"}>
            <Input name="accessoriesIn" placeholder={profile.id === "ASSISTENCIA" ? "Capa, chip, carregador…" : ""} />
          </Field>
        </div>
        <Field label={profile.defectLabel}>
          <Textarea name="reportedIssue" required placeholder={profile.defectPlaceholder} />
        </Field>
        <Field label="Observações internas">
          <Textarea name="internalNotes" placeholder="Combinados e observações da equipe…" />
        </Field>
      </Card>

      <div className="space-y-4">
        <Card>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Checklist de entrada
          </p>
          <div className="mt-3 space-y-2">
            {(profile.features.deviceCondition ? CONDITION_FIELDS : profile.checklist.map((label) => ({ key: label, label }))).map((f) => (
              <CheckRow
                key={f.key}
                label={f.label}
                checked={!!checks[f.key]}
                onToggle={() => setChecks({ ...checks, [f.key]: !checks[f.key] })}
              />
            ))}
          </div>
        </Card>
        {profile.features.deviceCondition && (
        <Card>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Avarias visíveis
          </p>
          <div className="mt-3 space-y-2">
            {DAMAGE_FIELDS.map((f) => (
              <CheckRow
                key={f.key}
                label={f.label}
                tone="danger"
                checked={!!checks[f.key]}
                onToggle={() => setChecks({ ...checks, [f.key]: !checks[f.key] })}
              />
            ))}
          </div>
        </Card>
        )}
        <Button className="w-full">{profile.openOsLabel}</Button>
      </div>
    </form>
  );
}
