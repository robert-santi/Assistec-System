"use client";

import { upsertCustomer } from "@/lib/actions/customers";
import { upsertDevice } from "@/lib/actions/devices";
import { upsertProduct } from "@/lib/actions/inventory";
import { createQuote } from "@/lib/actions/quotes";
import { createInvoice } from "@/lib/actions/invoices";
import { registerPayment, upsertPayable } from "@/lib/actions/finance";
import { upsertUser, upsertSupplier, upsertService, saveSettings } from "@/lib/actions/misc";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import {
  DEVICE_TYPES,
  PAYMENT_METHODS,
  PRODUCT_CATEGORIES,
  ROLES,
  INVOICE_TYPES,
} from "@/lib/constants";
import { useMemo, useState } from "react";

export function CustomerForm({
  customer,
}: {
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
        <Button type="submit">{customer ? "Salvar cliente" : "Cadastrar cliente"}</Button>
      </div>
    </form>
  );
}

export function DeviceForm({
  customers,
  presetCustomerId,
  device,
}: {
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
  return (
    <form action={upsertDevice} className="grid gap-4 sm:grid-cols-2">
      {device && <input type="hidden" name="id" value={device.id} />}
      <Field label="Cliente">
        <Select name="customerId" defaultValue={device?.customerId || presetCustomerId || ""} required>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Tipo">
        <Select name="type" defaultValue={device?.type || "CELULAR"}>
          {Object.entries(DEVICE_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Marca">
        <Input name="brand" required defaultValue={device?.brand} />
      </Field>
      <Field label="Modelo">
        <Input name="model" required defaultValue={device?.model} />
      </Field>
      <Field label="Cor">
        <Input name="color" defaultValue={device?.color || ""} />
      </Field>
      <Field label="IMEI">
        <Input name="imei" defaultValue={device?.imei || ""} />
      </Field>
      <Field label="IMEI 2">
        <Input name="imei2" defaultValue={device?.imei2 || ""} />
      </Field>
      <Field label="Número de série">
        <Input name="serialNumber" defaultValue={device?.serialNumber || ""} />
      </Field>
      <Field label="Armazenamento">
        <Input name="storage" defaultValue={device?.storage || ""} />
      </Field>
      <Field label="RAM">
        <Input name="ram" defaultValue={device?.ram || ""} />
      </Field>
      <Field label="Sistema">
        <Input name="osVersion" defaultValue={device?.osVersion || ""} />
      </Field>
      <Field label="Senha / PIN / padrão">
        <Input name="unlockCode" defaultValue={device?.unlockCode || ""} />
      </Field>
      <Field label="Acessórios do cliente">
        <Input name="accessories" defaultValue={device?.accessories || ""} />
      </Field>
      <Field label="Notas" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={device?.notes || ""} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar equipamento</Button>
      </div>
    </form>
  );
}

export function ProductForm({
  product,
  suppliers,
}: {
  product?: {
    id: string;
    sku: string;
    name: string;
    brand: string | null;
    category: string;
    ncm: string | null;
    cfop?: string | null;
    csosn?: string | null;
    icmsCst?: string | null;
    origin?: number;
    cest?: string | null;
    unit?: string;
    taxUnit?: string | null;
    taxQtyFactor?: number;
    gtinTax?: string | null;
    pisCst?: string | null;
    cofinsCst?: string | null;
    ipiCst?: string | null;
    benefitCode?: string | null;
    exTipi?: string | null;
    creditRate?: number | null;
    baseReduction?: number | null;
    icmsRate?: number | null;
    fcpRate?: number | null;
    ipiRate?: number | null;
    pisRate?: number | null;
    cofinsRate?: number | null;
    barcode: string | null;
    tags: string | null;
    costPrice: number;
    salePrice: number;
    stock: number;
    minStock: number;
    location: string | null;
    supplierId: string | null;
  };
  suppliers: { id: string; name: string }[];
}) {
  return (
    <form action={upsertProduct} className="grid gap-4 sm:grid-cols-2">
      {product && <input type="hidden" name="id" value={product.id} />}
      <Field label="SKU">
        <Input name="sku" required defaultValue={product?.sku} />
      </Field>
      <Field label="Nome">
        <Input name="name" required defaultValue={product?.name} />
      </Field>
      <Field label="Marca">
        <Input name="brand" defaultValue={product?.brand || ""} />
      </Field>
      <Field label="Categoria">
        <Select name="category" defaultValue={product?.category || "PECA"}>
          {Object.entries(PRODUCT_CATEGORIES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Código de barras (bipa na venda)">
        <Input name="barcode" defaultValue={product?.barcode || ""} placeholder="EAN / GTIN (vazio = SEM GTIN)" />
      </Field>
      <div className="sm:col-span-2 rounded-xl border border-line/70 p-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Fiscal — NF-e / NFC-e
        </p>
        <p className="mb-3 mt-1 text-xs text-muted">
          Para emitir nota, o item precisa destes dados. Campo vazio usa o
          padrão da loja (Configurações → Fiscal) — só o NCM é sempre do
          produto. Confira códigos e alíquotas com o contador.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="NCM (8 dígitos) *">
            <Input name="ncm" defaultValue={product?.ncm || ""} placeholder="85176259" inputMode="numeric" />
          </Field>
          <Field label="CEST (se tiver ST)">
            <Input name="cest" defaultValue={product?.cest || ""} placeholder="7 dígitos" inputMode="numeric" />
          </Field>
          <Field label="CFOP">
            <Input name="cfop" defaultValue={product?.cfop || ""} placeholder="padrão da loja" inputMode="numeric" />
          </Field>
          <Field label="Origem da mercadoria">
            <Select name="origin" defaultValue={String(product?.origin ?? 0)}>
              <option value="0">0 — Nacional</option>
              <option value="1">1 — Estrangeira (importação direta)</option>
              <option value="2">2 — Estrangeira (mercado interno)</option>
              <option value="3">3 — Nacional, conteúdo importado &gt;40%</option>
              <option value="4">4 — Nacional (PPB)</option>
              <option value="5">5 — Nacional, conteúdo importado ≤40%</option>
              <option value="6">6 — Estrangeira sem similar nacional</option>
              <option value="7">7 — Estrangeira no mercado interno sem similar</option>
              <option value="8">8 — Nacional, conteúdo importado &gt;70%</option>
            </Select>
          </Field>
          <Field label="CSOSN (Simples)">
            <Input name="csosn" defaultValue={product?.csosn || ""} placeholder="padrão da loja" inputMode="numeric" />
          </Field>
          <Field label="CST ICMS (regime normal)">
            <Input name="icmsCst" defaultValue={product?.icmsCst || ""} placeholder="padrão da loja" inputMode="numeric" />
          </Field>
          <Field label="Alíquota ICMS %">
            <Input name="icmsRate" type="number" step="0.01" defaultValue={product?.icmsRate ?? ""} placeholder="padrão" />
          </Field>
          <Field label="FCP % (se houver)">
            <Input name="fcpRate" type="number" step="0.01" defaultValue={product?.fcpRate ?? ""} />
          </Field>
          <Field label="Unidade comercial">
            <Input name="unit" defaultValue={product?.unit || "UN"} placeholder="UN" />
          </Field>
          <Field label="Unidade tributável">
            <Input name="taxUnit" defaultValue={product?.taxUnit || ""} placeholder="igual à comercial" />
          </Field>
          <Field label="Fator qtd. tributável">
            <Input name="taxQtyFactor" type="number" step="0.0001" defaultValue={product?.taxQtyFactor ?? 1} />
          </Field>
          <Field label="GTIN tributável">
            <Input name="gtinTax" defaultValue={product?.gtinTax || ""} placeholder="igual ao código de barras" />
          </Field>
          <Field label="CST PIS">
            <Input name="pisCst" defaultValue={product?.pisCst || ""} placeholder="padrão da loja" inputMode="numeric" />
          </Field>
          <Field label="Alíquota PIS %">
            <Input name="pisRate" type="number" step="0.01" defaultValue={product?.pisRate ?? ""} placeholder="padrão" />
          </Field>
          <Field label="CST COFINS">
            <Input name="cofinsCst" defaultValue={product?.cofinsCst || ""} placeholder="padrão da loja" inputMode="numeric" />
          </Field>
          <Field label="Alíquota COFINS %">
            <Input name="cofinsRate" type="number" step="0.01" defaultValue={product?.cofinsRate ?? ""} placeholder="padrão" />
          </Field>
          <Field label="CST IPI (se houver)">
            <Input name="ipiCst" defaultValue={product?.ipiCst || ""} inputMode="numeric" />
          </Field>
          <Field label="Alíquota IPI %">
            <Input name="ipiRate" type="number" step="0.01" defaultValue={product?.ipiRate ?? ""} />
          </Field>
          <Field label="Código de benefício (cBenef)">
            <Input name="benefitCode" defaultValue={product?.benefitCode || ""} placeholder="se o estado exigir" />
          </Field>
          <Field label="Crédito Simples % (CSOSN 101/201)">
            <Input name="creditRate" type="number" step="0.01" defaultValue={product?.creditRate ?? ""} placeholder="padrão" />
          </Field>
          <Field label="Redução de base ICMS %">
            <Input name="baseReduction" type="number" step="0.01" defaultValue={product?.baseReduction ?? ""} placeholder="padrão" />
          </Field>
          <Field label="EX TIPI">
            <Input name="exTipi" defaultValue={product?.exTipi || ""} inputMode="numeric" />
          </Field>
        </div>
      </div>
      <Field label="Etiquetas / tags">
        <Input name="tags" defaultValue={product?.tags || ""} placeholder="película, iphone, vitrine" />
      </Field>
      <Field label="Custo">
        <Input name="costPrice" type="number" step="0.01" defaultValue={product?.costPrice ?? 0} />
      </Field>
      <Field label="Venda">
        <Input name="salePrice" type="number" step="0.01" defaultValue={product?.salePrice ?? 0} />
      </Field>
      {!product && (
        <Field label="Estoque inicial">
          <Input name="stock" type="number" step="0.01" defaultValue={0} />
        </Field>
      )}
      <Field label="Estoque mínimo">
        <Input name="minStock" type="number" step="0.01" defaultValue={product?.minStock ?? 1} />
      </Field>
      <Field label="Localização">
        <Input name="location" placeholder="Gaveta A3" defaultValue={product?.location || ""} />
      </Field>
      <Field label="Fornecedor">
        <Select name="supplierId" defaultValue={product?.supplierId || ""}>
          <option value="">—</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit">Salvar produto</Button>
      </div>
    </form>
  );
}

type Line = { type: string; description: string; qty: number; unitPrice: number };

export function QuoteForm({
  customers,
  devices,
}: {
  customers: { id: string; name: string }[];
  devices: { id: string; customerId: string; brand: string; model: string }[];
}) {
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
        <Field label="Cliente">
          <Select name="customerId" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Equipamento">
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
}: {
  service?: {
    id: string;
    name: string;
    category: string;
    deviceType: string;
    defaultPrice: number;
    estimatedMinutes: number;
  };
}) {
  return (
    <form action={upsertService} className="grid gap-3 sm:grid-cols-5">
      {service && <input type="hidden" name="id" value={service.id} />}
      <Field label="Serviço">
        <Input name="name" required defaultValue={service?.name} />
      </Field>
      <Field label="Categoria">
        <Input name="category" defaultValue={service?.category || "GERAL"} />
      </Field>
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

export function PayableForm({ suppliers }: { suppliers: { id: string; name: string }[] }) {
  return (
    <form action={upsertPayable} className="grid gap-3 sm:grid-cols-4">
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
      <Field label="Descrição">
        <Input name="description" required />
      </Field>
      <Field label="Valor">
        <Input name="amount" type="number" step="0.01" required />
      </Field>
      <Field label="Vencimento">
        <Input name="dueDate" type="date" required />
      </Field>
      <div className="sm:col-span-4">
        <Button type="submit" size="sm">
          Lançar conta
        </Button>
      </div>
    </form>
  );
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
