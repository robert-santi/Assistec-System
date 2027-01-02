"use client";

import {
  addInternalPart,
  addWorkOrderItem,
  removeWorkOrderItem,
  setWorkOrderStatus,
  updateWorkOrderMeta,
} from "@/lib/actions/orders";
import { registerPayment } from "@/lib/actions/finance";
import { issueInvoiceFromOrder } from "@/lib/actions/invoices";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { OS_FLOW, OS_STATUS, ORIGIN, PAYMENT_METHODS, PRIORITY } from "@/lib/constants";
import { money } from "@/lib/format";
import { branchProfile, branchStatusLabel } from "@/lib/branch";


export function StatusPipeline({ id, current, branch }: { id: string; current: string; branch?: string }) {
  const profile = branchProfile(branch);
  return (
    <div className="flex flex-wrap gap-1.5">
      {OS_FLOW.map((s) => (
        <form key={s} action={setWorkOrderStatus.bind(null, id, s)}>
          <button
            className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
              current === s ? "bg-brass text-white" : "bg-paper-2 text-ink hover:bg-line"
            }`}
          >
            {branchStatusLabel(profile, s)}
          </button>
        </form>
      ))}
      <form action={setWorkOrderStatus.bind(null, id, "GARANTIA")}>
        <button className="rounded-full bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-800">
          {branchStatusLabel(profile, "GARANTIA")}
        </button>
      </form>
      <form action={setWorkOrderStatus.bind(null, id, "CANCELADA")}>
        <button className="rounded-full bg-zinc-200 px-3 py-1 text-[11px] font-semibold text-zinc-700">
          Cancelar
        </button>
      </form>
    </div>
  );
}

export function OsMetaForm({
  os,
  techs,
  branch,
}: {
  branch?: string;
  os: {
    id: string;
    reportedIssue: string;
    diagnosis: string | null;
    solution: string | null;
    internalNotes: string | null;
    publicNotes: string | null;
    accessoriesIn: string | null;
    technicianId: string | null;
    priority: string;
    origin: string;
    warrantyDays: number;
    discount: number;
    estimatedReadyAt: Date | string | null;
  };
  techs: { id: string; name: string }[];
}) {
  const profile = branchProfile(branch);
  const est = os.estimatedReadyAt
    ? new Date(os.estimatedReadyAt).toISOString().slice(0, 16)
    : "";
  return (
    <form action={updateWorkOrderMeta} className="space-y-3">
      <input type="hidden" name="id" value={os.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={profile.technicianLabel}>
          <Select name="technicianId" defaultValue={os.technicianId || ""}>
            <option value="">—</option>
            {techs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prioridade">
          <Select name="priority" defaultValue={os.priority}>
            {Object.entries(PRIORITY).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Origem">
          <Select name="origin" defaultValue={os.origin}>
            {Object.entries(ORIGIN).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Previsão">
          <Input type="datetime-local" name="estimatedReadyAt" defaultValue={est} />
        </Field>
        <Field label="Garantia (dias)">
          <Input type="number" name="warrantyDays" defaultValue={os.warrantyDays} />
        </Field>
        <Field label="Desconto (R$)">
          <Input type="number" step="0.01" name="discount" defaultValue={os.discount} />
        </Field>
      </div>
      <Field label={profile.defectLabel}>
        <Textarea name="reportedIssue" defaultValue={os.reportedIssue} />
      </Field>
      <Field label={profile.id === "ASSISTENCIA" ? "Diagnóstico técnico" : "Avaliação"}>
        <Textarea name="diagnosis" defaultValue={os.diagnosis || ""} />
      </Field>
      <Field label="Solução / serviço executado">
        <Textarea name="solution" defaultValue={os.solution || ""} />
      </Field>
      <Field label={profile.id === "ASSISTENCIA" ? "Acessórios" : "Itens junto"}>
        <Input name="accessoriesIn" defaultValue={os.accessoriesIn || ""} />
      </Field>
      <Field label={profile.features.tracking ? `Recado para o ${profile.customerSingular.toLowerCase()} (aparece no link público)` : `Recado para o ${profile.customerSingular.toLowerCase()}`}>
        <Textarea name="publicNotes" defaultValue={os.publicNotes || ""} placeholder="Ex.: Aprovado, fica pronto sexta." />
      </Field>
      <Field label="Notas internas (só a equipe vê)">
        <Textarea name="internalNotes" defaultValue={os.internalNotes || ""} />
      </Field>
      <Button type="submit" variant="outline">
        Salvar dados
      </Button>
    </form>
  );
}

export function AddItemForm({
  workOrderId,
  products,
  services,
  branch,
}: {
  branch?: string;
  workOrderId: string;
  products: { id: string; name: string; salePrice: number; stock: number }[];
  services: { id: string; name: string; defaultPrice: number }[];
}) {
  const profile = branchProfile(branch);
  return (
    <form action={addWorkOrderItem} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="workOrderId" value={workOrderId} />
      <Field label="Tipo">
        <Select name="type" defaultValue="SERVICO">
          <option value="SERVICO">Serviço / mão de obra</option>
          <option value="PECA">{profile.id === "ASSISTENCIA" ? "Peça vendida separada (avançado)" : "Item vendido separado (avançado)"}</option>
        </Select>
      </Field>
      <Field label={profile.id === "ASSISTENCIA" ? "Peça do estoque" : "Produto do estoque"}>
        <Select name="productId">
          <option value="">—</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {money(p.salePrice)} · est. {p.stock}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Serviço do catálogo">
        <Select
          name="servicePick"
          onChange={(e) => {
            const s = services.find((x) => x.id === e.target.value);
            if (!s) return;
            const form = e.currentTarget.form;
            if (!form) return;
            (form.elements.namedItem("description") as HTMLInputElement).value = s.name;
            (form.elements.namedItem("unitPrice") as HTMLInputElement).value = String(s.defaultPrice);
          }}
        >
          <option value="">—</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {money(s.defaultPrice)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Descrição">
        <Input name="description" placeholder="Troca de tela, MO, conector…" />
      </Field>
      <Field label="Qtd">
        <Input name="qty" type="number" step="0.01" defaultValue={1} />
      </Field>
      <Field label="Preço unitário">
        <Input name="unitPrice" type="number" step="0.01" defaultValue={0} />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">
          Adicionar item
        </Button>
      </div>
    </form>
  );
}

export function RemoveItemButton({ id }: { id: string }) {
  return (
    <form action={removeWorkOrderItem.bind(null, id)}>
      <button className="text-xs text-danger hover:underline">remover</button>
    </form>
  );
}

export function PaymentForm({
  workOrderId,
  customerId,
  balance,
}: {
  workOrderId: string;
  customerId: string;
  balance: number;
}) {
  return (
    <form action={registerPayment} className="space-y-3">
      <input type="hidden" name="workOrderId" value={workOrderId} />
      <input type="hidden" name="customerId" value={customerId} />
      <Field label="Valor">
        <Input name="amount" type="number" step="0.01" defaultValue={balance > 0 ? balance.toFixed(2) : ""} />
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
      <Field label="Parcelas">
        <Input name="installments" type="number" defaultValue={1} />
      </Field>
      <Button type="submit" size="sm" className="w-full">
        Registrar pagamento
      </Button>
    </form>
  );
}

export function IssueInvoiceButton({ workOrderId }: { workOrderId: string }) {
  return (
    <form action={issueInvoiceFromOrder.bind(null, workOrderId, "NFS")}>
      <Button type="submit" variant="secondary" className="w-full">
        Emitir NFS-e do serviço
      </Button>
    </form>
  );
}



// Peça interna escondida: só baixa/custo, fora da nota, dos impressos
// do cliente e do total. A OS fatura o serviço inteiro.
export function AddInternalPartForm({
  workOrderId,
  products,
  branch,
}: {
  workOrderId: string;
  products: { id: string; name: string; stock: number }[];
  branch?: string;
}) {
  const profile = branchProfile(branch);
  const partLabel = profile.id === "ASSISTENCIA" ? "peça" : "material";
  return (
    <form action={addInternalPart} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="workOrderId" value={workOrderId} />
      <Field label={profile.id === "ASSISTENCIA" ? "Peça do estoque (interna)" : "Material do estoque (interno)"}>
        <Select name="productId" required>
          <option value="">Escolha o {partLabel}…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · est. {p.stock}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Qtd">
        <Input name="qty" type="number" step="0.01" defaultValue={1} />
      </Field>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="isWarranty" />
        Troca em garantia (nova baixa, sem cobrar serviço de novo)
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" variant="outline">
          Vincular {partLabel} interno
        </Button>
        <p className="mt-2 text-xs text-muted">
          Baixa do estoque ao concluir/entregar; cancelar ou reabrir
          estorna. Não aparece na nota nem no impresso do {profile.customerSingular.toLowerCase()}.
        </p>
      </div>
    </form>
  );
}
