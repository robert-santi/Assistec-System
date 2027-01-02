"use client";

import { upsertCustomer } from "@/lib/actions/customers";
import { upsertDevice } from "@/lib/actions/devices";
import { createQuote } from "@/lib/actions/quotes";
import { createInvoice } from "@/lib/actions/invoices";
import { registerPayment, createFinanceEntryAction } from "@/lib/actions/finance";
import { upsertUser, upsertSupplier, upsertService, saveSettings } from "@/lib/actions/misc";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import {
  DEVICE_TYPES,
  FINANCE_CATEGORIES,
  PAYMENT_METHODS,
  PRODUCT_CATEGORIES,
  ROLES,
  INVOICE_TYPES,
} from "@/lib/constants";
import { useActionState, useEffect, useMemo, useState } from "react";
import { branchProfile } from "@/lib/branch";

export function CustomerForm({
  customer,
  branch,
}: {
  branch?: string;
  customer?: {
    id: string;
    type: string;
    name: string;
    tradeName: string | null;
    document: string;
    ie: string | null;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    zip: string | null;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    notes: string | null;
    tags: string | null;
  };
}) {
  const profile = branchProfile(branch);
  return (
    <form action={upsertCustomer} className="grid gap-4 sm:grid-cols-2">
      {customer && <input type="hidden" name="id" value={customer.id} />}
      <Field label="Tipo">
        <Select name="type" defaultValue={customer?.type || "PF"}>
          <option value="PF">Pessoa física</option>
          <option value="PJ">Pessoa jurídica</option>
        </Select>
      </Field>
      <Field label="Nome / razão social">
        <Input name="name" required defaultValue={customer?.name} />
      </Field>
      <Field label="Nome fantasia">
        <Input name="tradeName" defaultValue={customer?.tradeName || ""} />
      </Field>
      <Field label="CPF / CNPJ">
        <Input name="document" required defaultValue={customer?.document} />
      </Field>
      <Field label="IE">
        <Input name="ie" defaultValue={customer?.ie || ""} />
      </Field>
      <Field label="E-mail">
        <Input name="email" type="email" defaultValue={customer?.email || ""} />
      </Field>
      <Field label="Telefone">
        <Input name="phone" defaultValue={customer?.phone || ""} />
      </Field>
      <Field label="WhatsApp">
        <Input name="whatsapp" defaultValue={customer?.whatsapp || ""} />
      </Field>
      <Field label="CEP">
        <Input name="zip" defaultValue={customer?.zip || ""} />
      </Field>
      <Field label="Logradouro">
        <Input name="street" defaultValue={customer?.street || ""} />
      </Field>
      <Field label="Número">
        <Input name="number" defaultValue={customer?.number || ""} />
      </Field>
      <Field label="Complemento">
        <Input name="complement" defaultValue={customer?.complement || ""} />
      </Field>
      <Field label="Bairro">
        <Input name="neighborhood" defaultValue={customer?.neighborhood || ""} />
      </Field>
      <Field label="Cidade">
        <Input name="city" defaultValue={customer?.city || ""} />
      </Field>
      <Field label="UF">
        <Input name="state" defaultValue={customer?.state || "SP"} />
      </Field>
      <Field label="Tags">
        <Input name="tags" placeholder="vip, empresa, recorrente" defaultValue={customer?.tags || ""} />
      </Field>
      <Field label="Observações" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={customer?.notes || ""} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">{customer ? `Salvar ${profile.customerSingular.toLowerCase()}` : `Cadastrar ${profile.customerSingular.toLowerCase()}`}</Button>
      </div>
    </form>
  );
}

export function DeviceForm({
  customers,
  presetCustomerId,
  device,
  branch,
}: {
  branch?: string;
  customers: { id: string; name: string }[];
  presetCustomerId?: string;
  device?: {
    id: string;
    customerId: string;
    type: string;
    brand: string;
    model: string;
    color: string | null;
    imei: string | null;
    imei2: string | null;
    serialNumber: string | null;
    storage: string | null;
    ram: string | null;
    osVersion: string | null;
    unlockCode: string | null;
    accessories: string | null;
    notes: string | null;
  };
}) {
  const profile = branchProfile(branch);
  const pet = profile.id === "PETSHOP";
  const brandLabel = pet ? "Nome do pet" : profile.id === "SERRALHERIA" ? "Local" : profile.id === "FERRAGEM" ? "Item" : "Marca";
  const modelLabel = pet ? "Raça / porte" : profile.id === "ASSISTENCIA" ? "Modelo" : "Medidas / detalhes";
  return (
    <form action={upsertDevice} className="grid gap-4 sm:grid-cols-2">
      {device && <input type="hidden" name="id" value={device.id} />}
      <Field label={profile.customerSingular}>
        <Select name="customerId" defaultValue={device?.customerId || presetCustomerId || ""} required>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      {profile.features.deviceCondition && (
      <Field label="Tipo">
        <Select name="type" defaultValue={device?.type || "CELULAR"}>
          {Object.entries(DEVICE_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      )}
      <Field label={brandLabel}>
        <Input name="brand" required defaultValue={device?.brand} />
      </Field>
      <Field label={modelLabel}>
        <Input name="model" required defaultValue={device?.model} />
      </Field>
      <Field label={pet ? "Cor do pelo" : "Cor"}>
        <Input name="color" defaultValue={device?.color || ""} />
      </Field>
      {profile.features.imei && (
      <Field label="IMEI">
        <Input name="imei" defaultValue={device?.imei || ""} />
      </Field>
      )}
      {profile.features.imei && (
      <Field label="IMEI 2">
        <Input name="imei2" defaultValue={device?.imei2 || ""} />
      </Field>
      )}
      {profile.features.imei && (
      <Field label="Número de série">
        <Input name="serialNumber" defaultValue={device?.serialNumber || ""} />
      </Field>
      )}
      {profile.features.imei && (
      <Field label="Armazenamento">
        <Input name="storage" defaultValue={device?.storage || ""} />
      </Field>
      )}
      {profile.features.imei && (
      <Field label="RAM">
        <Input name="ram" defaultValue={device?.ram || ""} />
      </Field>
      )}
      {profile.features.imei && (
      <Field label="Sistema">
        <Input name="osVersion" defaultValue={device?.osVersion || ""} />
      </Field>
      )}
      {profile.features.devicePassword && (
      <Field label="Senha / PIN / padrão">
        <Input name="unlockCode" defaultValue={device?.unlockCode || ""} />
      </Field>
      )}
      <Field label={profile.id === "ASSISTENCIA" ? "Acessórios do cliente" : "Itens junto"}>
        <Input name="accessories" defaultValue={device?.accessories || ""} />
      </Field>
      <Field label="Notas" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={device?.notes || ""} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar {profile.deviceSingular.toLowerCase()}</Button>
      </div>
    </form>
  );
}

type Line = { type: string; description: string; qty: number; unitPrice: number };

export function QuoteForm({
  customers,
  devices,
  branch,
}: {
  customers: { id: string; name: string }[];
  devices: { id: string; customerId: string; brand: string; model: string }[];
  branch?: string;
}) {
  const profile = branchProfile(branch);
  const [customerId, setCustomerId] = useState(customers[0]?.id || "");
  const [lines, setLines] = useState<Line[]>([
    { type: "SERVICO", description: "", qty: 1, unitPrice: 0 },
  ]);
  const filtered = useMemo(
    () => devices.filter((d) => d.customerId === customerId),
    [devices, customerId]
  );
  const total = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  return (
    <form action={createQuote} className="space-y-4">
      <input type="hidden" name="itemsJson" value={JSON.stringify(lines)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={profile.customerSingular}>
          <Select name="customerId" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={profile.deviceSingular}>
          <Select name="deviceId">
            <option value="">—</option>
            {filtered.map((d) => (
              <option key={d.id} value={d.id}>
                {d.brand} {d.model}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Validade">
          <Input type="date" name="validUntil" />
        </Field>
        <Field label="Desconto">
          <Input type="number" step="0.01" name="discount" defaultValue={0} />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea name="notes" />
        </Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-12">
            <Select
              className="sm:col-span-2"
              value={l.type}
              onChange={(e) => {
                const n = [...lines];
                n[i] = { ...n[i], type: e.target.value };
                setLines(n);
              }}
            >
              <option value="SERVICO">Serviço</option>
              <option value="PECA">Peça</option>
            </Select>
            <Input
              className="sm:col-span-5"
              placeholder="Descrição"
              value={l.description}
              onChange={(e) => {
                const n = [...lines];
                n[i] = { ...n[i], description: e.target.value };
                setLines(n);
              }}
            />
            <Input
              className="sm:col-span-2"
              type="number"
              value={l.qty}
              onChange={(e) => {
                const n = [...lines];
                n[i] = { ...n[i], qty: Number(e.target.value) };
                setLines(n);
              }}
            />
            <Input
              className="sm:col-span-3"
              type="number"
              step="0.01"
              value={l.unitPrice}
              onChange={(e) => {
                const n = [...lines];
                n[i] = { ...n[i], unitPrice: Number(e.target.value) };
                setLines(n);
              }}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setLines([...lines, { type: "SERVICO", description: "", qty: 1, unitPrice: 0 }])}
        >
          Adicionar linha
        </Button>
      </div>
      <p className="text-sm font-semibold">Subtotal {total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p>
      <Button type="submit">Salvar orçamento</Button>
    </form>
  );
}

export function InvoiceForm({ customers }: { customers: { id: string; name: string }[] }) {
  const [lines, setLines] = useState<Line[]>([
    { type: "SERVICO", description: "Serviço técnico", qty: 1, unitPrice: 0 },
  ]);
  return (
    <form action={createInvoice} className="space-y-4">
      <input type="hidden" name="itemsJson" value={JSON.stringify(lines)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cliente">
          <Select name="customerId" required>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo">
          <Select name="type" defaultValue="NFS">
            {Object.entries(INVOICE_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Desconto">
          <Input name="discount" type="number" step="0.01" defaultValue={0} />
        </Field>
        <Field label="Impostos">
          <Input name="tax" type="number" step="0.01" defaultValue={0} />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea name="notes" />
        </Field>
      </div>
      {lines.map((l, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-12">
          <Input
            className="sm:col-span-7"
            placeholder="Descrição"
            value={l.description}
            onChange={(e) => {
              const n = [...lines];
              n[i] = { ...n[i], description: e.target.value };
              setLines(n);
            }}
          />
          <Input
            className="sm:col-span-2"
            type="number"
            value={l.qty}
            onChange={(e) => {
              const n = [...lines];
              n[i] = { ...n[i], qty: Number(e.target.value) };
              setLines(n);
            }}
          />
          <Input
            className="sm:col-span-3"
            type="number"
            step="0.01"
            value={l.unitPrice}
            onChange={(e) => {
              const n = [...lines];
              n[i] = { ...n[i], unitPrice: Number(e.target.value) };
              setLines(n);
            }}
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setLines([...lines, { type: "SERVICO", description: "", qty: 1, unitPrice: 0 }])}
      >
        Linha
      </Button>
      <div>
        <Button type="submit">Emitir documento</Button>
      </div>
    </form>
  );
}

export function UserForm({
  user,
}: {
  user?: {
    id: string;
    name: string;
    email: string;
    role: string;
    phone: string | null;
    commissionPercent: number;
  };
}) {
  return (
    <form action={upsertUser} className="grid gap-4 sm:grid-cols-2">
      {user && <input type="hidden" name="id" value={user.id} />}
      <Field label="Nome">
        <Input name="name" required defaultValue={user?.name} />
      </Field>
      <Field label="E-mail">
        <Input name="email" type="email" required defaultValue={user?.email} />
      </Field>
      <Field label="Perfil">
        <Select name="role" defaultValue={user?.role || "ATENDENTE"}>
          {Object.entries(ROLES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Telefone">
        <Input name="phone" defaultValue={user?.phone || ""} />
      </Field>
      <Field label="Comissão %">
        {/* step="any": as setinhas andam de 1 em 1 (0 → 1 → 2, pedido do
            Robert) e digitar decimal na mão (ex.: 2,5) continua valendo. */}
        <Input name="commissionPercent" type="number" step="any" min={0} max={100} defaultValue={user?.commissionPercent ?? 0} />
      </Field>
      <Field label={user ? "Nova senha (opcional)" : "Senha (mínimo 4 — pode ser PIN)"}>
        <Input name="password" type="password" required={!user} minLength={4} placeholder="mínimo 4 caracteres" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar colaborador</Button>
      </div>
    </form>
  );
}

export function SupplierForm({
  supplier,
}: {
  supplier?: {
    id: string;
    name: string;
    document: string | null;
    contact: string | null;
    phone: string | null;
    email: string | null;
    notes: string | null;
  };
}) {
  return (
    <form action={upsertSupplier} className="grid gap-4 sm:grid-cols-2">
      {supplier && <input type="hidden" name="id" value={supplier.id} />}
      <Field label="Nome">
        <Input name="name" required defaultValue={supplier?.name} />
      </Field>
      <Field label="CNPJ">
        <Input name="document" defaultValue={supplier?.document || ""} />
      </Field>
      <Field label="Contato">
        <Input name="contact" defaultValue={supplier?.contact || ""} />
      </Field>
      <Field label="Telefone">
        <Input name="phone" defaultValue={supplier?.phone || ""} />
      </Field>
      <Field label="E-mail">
        <Input name="email" defaultValue={supplier?.email || ""} />
      </Field>
      <Field label="Notas" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={supplier?.notes || ""} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar fornecedor</Button>
      </div>
    </form>
  );
}

export function ServiceForm({
  service,
  branch,
}: {
  branch?: string;
  service?: {
    id: string;
    name: string;
    category: string;
    deviceType: string;
    defaultPrice: number;
    estimatedMinutes: number;
  };
}) {
  const profile = branchProfile(branch);
  return (
    <form action={upsertService} className="grid gap-3 sm:grid-cols-5">
      {service && <input type="hidden" name="id" value={service.id} />}
      <Field label="Serviço">
        <Input name="name" required defaultValue={service?.name} />
      </Field>
      <Field label="Categoria">
        <Input name="category" defaultValue={service?.category || "GERAL"} />
      </Field>
      {profile.features.deviceCondition && (
      <Field label="Tipo aparelho">
        <Select name="deviceType" defaultValue={service?.deviceType || "TODOS"}>
          <option value="TODOS">Todos</option>
          {Object.entries(DEVICE_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      )}
      <Field label="Preço">
        <Input name="defaultPrice" type="number" step="0.01" defaultValue={service?.defaultPrice} />
      </Field>
      <Field label="Minutos">
        <Input name="estimatedMinutes" type="number" defaultValue={service?.estimatedMinutes ?? 60} />
      </Field>
      <div className="sm:col-span-5">
        <Button type="submit" size="sm">
          {service ? "Salvar serviço" : "Adicionar serviço"}
        </Button>
      </div>
    </form>
  );
}

export function FinanceEntryForm({
  suppliers,
  customers,
}: {
  suppliers: { id: string; name: string }[];
  customers: { id: string; name: string }[];
}) {
  const [kind, setKind] = useState("PAGAR");
  const [mode, setMode] = useState("UNICA");
  const [state, formAction] = useActionState(createFinanceEntryAction, {});
  // Após gravar, o formulário limpa: volta tipo/repetição ao padrão
  // para o seletor não ficar diferente do estado.
  useEffect(() => {
    if (state.ok) {
      setKind("PAGAR");
      setMode("UNICA");
    }
  }, [state.ok]);
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-4">
      {state.error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger sm:col-span-4">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="rounded-xl bg-ok/10 px-3 py-2 text-sm font-medium text-ok sm:col-span-4">
          Lançamento gravado.
        </p>
      )}
      <Field label="Tipo">
        <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="PAGAR">Conta a pagar</option>
          <option value="RECEBER">Conta a receber</option>
        </Select>
      </Field>
      <Field label="Descrição">
        <Input name="description" required placeholder={kind === "PAGAR" ? "Aluguel, fornecedor…" : "Cliente, crediário…"} />
      </Field>
      <Field label={mode === "PARCELADA" ? "Valor total (R$)" : "Valor (R$)"}>
        <Input name="amount" type="number" step="0.01" required />
      </Field>
      <Field label={mode === "UNICA" ? "Vencimento" : "Primeiro vencimento"}>
        <Input name="dueDate" type="date" required />
      </Field>
      <Field label="Categoria">
        <Input name="category" list="finance-categories" placeholder="Aluguel, peças…" />
        <datalist id="finance-categories">
          {FINANCE_CATEGORIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      {kind === "PAGAR" ? (
        <Field label="Fornecedor">
          <Select name="supplierId">
            <option value="">—</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label="Cliente">
          <Select name="customerId">
            <option value="">—</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Repetição">
        <Select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="UNICA">Única</option>
          <option value="RECORRENTE">Recorrente (valor cheio)</option>
          <option value="PARCELADA">Parcelada (divide o total)</option>
        </Select>
      </Field>
      {mode !== "UNICA" && (
        <>
          <Field label={mode === "PARCELADA" ? "Nº de parcelas" : "Repetir quantas vezes"}>
            <Input name="count" type="number" min={2} max={60} defaultValue={12} required />
          </Field>
          <Field label="Intervalo">
            <Select name="interval" defaultValue="MENSAL">
              <option value="MENSAL">Mensal</option>
              <option value="SEMANAL">Semanal</option>
            </Select>
          </Field>
        </>
      )}
      <div className="sm:col-span-4">
        <Button type="submit" size="sm">
          Lançar {kind === "PAGAR" ? "conta a pagar" : "conta a receber"}
        </Button>
        <p className="mt-1 text-xs text-muted">
          Recorrente repete o valor cheio (aluguel, internet). Parcelada divide o
          total em vencimentos (compra de peças em 3x).
        </p>
      </div>
    </form>
  );
}

export function PayableForm({ suppliers }: { suppliers: { id: string; name: string }[] }) {
  return <FinanceEntryForm suppliers={suppliers} customers={[]} />;
}

export function QuickPaymentForm({ customers }: { customers: { id: string; name: string }[] }) {
  return (
    <form action={registerPayment} className="grid gap-3 sm:grid-cols-4">
      <Field label="Cliente">
        <Select name="customerId">
          <option value="">—</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Valor">
        <Input name="amount" type="number" step="0.01" required />
      </Field>
      <Field label="Forma">
        <Select name="method" defaultValue="PIX">
          {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Obs.">
        <Input name="notes" />
      </Field>
      <div className="sm:col-span-4">
        <Button type="submit" size="sm">
          Entrada avulsa
        </Button>
      </div>
    </form>
  );
}

export function SettingsForm({ s }: { s: Record<string, string | number> }) {
  const fields: [string, string][] = [
    ["companyName", "Razão social"],
    ["tradeName", "Nome fantasia"],
    ["document", "CNPJ"],
    ["ie", "Inscrição estadual"],
    ["im", "Inscrição municipal"],
    ["phone", "Telefone"],
    ["email", "E-mail"],
    ["website", "Site"],
    ["zip", "CEP"],
    ["street", "Logradouro"],
    ["number", "Número"],
    ["complement", "Complemento"],
    ["neighborhood", "Bairro"],
    ["city", "Cidade"],
    ["state", "UF"],
    ["pixKey", "Chave PIX"],
    ["googleReviewUrl", "Link da avaliação no Google"],
  ];
  return (
    <form action={saveSettings} className="grid gap-4 sm:grid-cols-2">
      {fields.map(([k, label]) => (
        <Field key={k} label={label}>
          <Input name={k} defaultValue={String(s[k] ?? "")} />
        </Field>
      ))}
      <Field label="Garantia padrão (dias)">
        <Input name="warrantyDefaultDays" type="number" defaultValue={Number(s.warrantyDefaultDays || 90)} />
      </Field>
      <Field label="Termos da OS" className="sm:col-span-2">
        <Textarea name="osTerms" defaultValue={String(s.osTerms || "")} className="min-h-32" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar configurações</Button>
      </div>
    </form>
  );
}
