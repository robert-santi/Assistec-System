"use client";

// Cadastro de produto em janela grande com abas Dados / Preços e
// estoque / Fiscal. A aba Fiscal só aparece para ADMIN/FINANCEIRO; para
// atendente/técnico os campos fiscais nem são enviados (o servidor
// preserva o que já estava cadastrado).
import { useActionState, useState } from "react";
import { upsertProductAction } from "@/lib/actions/inventory";
import { Button, Field, Input, Select } from "@/components/ui";
import { PRODUCT_CATEGORIES, DEVICE_CONDITIONS, DEVICE_ORIGINS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { branchProfile } from "@/lib/branch";

export type ProductFormData = {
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
  imei1?: string | null;
  imei2?: string | null;
  batteryHealth?: number | null;
  deviceCondition?: string | null;
  deviceOrigin?: string | null;
  wholesalePrice?: number;
};

// Modelos do ramo assistência técnica + acessórios: NCM sugerido e
// editável. NCM muda com material/composição — conferir com o contador
// ou pelo XML do fornecedor (que manda no cadastro real).
const TEMPLATES = [
  { id: "capa", label: "Capa de celular", ncm: "39269090", category: "ACESSORIO" },
  { id: "pelicula", label: "Película", ncm: "39201099", category: "ACESSORIO" },
  { id: "carregador", label: "Carregador / fonte USB", ncm: "85044010", category: "ACESSORIO" },
  { id: "cabo", label: "Cabo USB", ncm: "85444200", category: "ACESSORIO" },
  { id: "fone", label: "Fone de ouvido", ncm: "85183000", category: "ACESSORIO" },
  { id: "bateria", label: "Bateria de lítio", ncm: "85076000", category: "PECA" },
  { id: "tela", label: "Tela / display", ncm: "85177090", category: "PECA" },
  { id: "conector", label: "Conector de carga", ncm: "85366990", category: "PECA" },
  { id: "fonte-notebook", label: "Fonte de notebook", ncm: "85044090", category: "PECA" },
  { id: "mouse", label: "Mouse", ncm: "84716053", category: "ACESSORIO" },
  { id: "teclado", label: "Teclado", ncm: "84716052", category: "ACESSORIO" },
  { id: "ssd", label: "SSD / pendrive", ncm: "85235110", category: "PECA" },
  { id: "memoria", label: "Memória RAM", ncm: "84733042", category: "PECA" },
] as const;

type Tab = "dados" | "precos" | "fiscal";

export function ProductForm({
  product,
  suppliers,
  canFiscal = false,
  fiscalEnabled = false,
  initialTab = "dados",
  branch,
}: {
  branch?: string;
  product?: ProductFormData;
  suppliers: { id: string; name: string }[];
  canFiscal?: boolean;
  fiscalEnabled?: boolean;
  initialTab?: Tab;
}) {
  const profile = branchProfile(branch);
  const [tab, setTab] = useState<Tab>(
    initialTab === "fiscal" && !canFiscal ? "dados" : initialTab
  );
  const [error, setError] = useState("");
  const [state, formAction] = useActionState(upsertProductAction, {});
  const [category, setCategory] = useState(product?.category && (profile.features.imei || product.category !== "APARELHO") ? product.category : "PECA");
  const [ncm, setNcm] = useState(product?.ncm || "");
  const [cfop, setCfop] = useState(product?.cfop || "");
  const [csosn, setCsosn] = useState(product?.csosn || "");
  const [unit, setUnit] = useState(product?.unit || "UN");
  const [template, setTemplate] = useState("");
  const [templateSt, setTemplateSt] = useState(false);

  const applyTemplate = () => {
    const t = TEMPLATES.find((x) => x.id === template);
    if (!t) return;
    setNcm(t.ncm);
    setCategory(t.category);
    setUnit("UN");
    // Preset do ramo no Simples; ST troca CFOP/CSOSN. Contador confirma.
    setCfop(templateSt ? "5405" : "5102");
    setCsosn(templateSt ? "500" : "102");
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "dados", label: "Dados" },
    { id: "precos", label: "Preços e estoque" },
    ...(canFiscal ? [{ id: "fiscal" as Tab, label: "Fiscal" }] : []),
  ];

  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(e) => {
        const form = e.currentTarget;
        const sku = (form.elements.namedItem("sku") as HTMLInputElement)?.value.trim();
        const name = (form.elements.namedItem("name") as HTMLInputElement)?.value.trim();
        if (!sku || !name) {
          e.preventDefault();
          setTab("dados");
          setError("SKU e nome são obrigatórios (aba Dados).");
        }
      }}
    >
      {product && <input type="hidden" name="id" value={product.id} />}
      <div className="mb-4 flex gap-1 rounded-2xl border border-line/70 bg-black/20 p-1" role="tablist" aria-label="Abas do produto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "min-h-10 flex-1 rounded-xl px-3 text-sm font-semibold transition",
              tab === t.id
                ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_6px_18px_var(--glow)]"
                : "text-muted hover:bg-[var(--hover)] hover:text-ink"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {(error || state.error) && (
        <p className="mb-3 rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
          {error || state.error}
        </p>
      )}

      <div className={cn("grid gap-4 sm:grid-cols-2", tab !== "dados" && "hidden")}>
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
          <Select name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(PRODUCT_CATEGORIES)
              .filter(([k]) => profile.features.imei || k !== "APARELHO")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {!profile.features.imei && k === "PECA" ? "Material / produto" : v}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Código de barras (bipa na venda)">
          <Input name="barcode" defaultValue={product?.barcode || ""} placeholder="EAN / GTIN (vazio = SEM GTIN)" />
        </Field>
        <Field label="Etiquetas / tags">
          <Input name="tags" defaultValue={product?.tags || ""} placeholder={profile.id === "ASSISTENCIA" ? "película, iphone, vitrine" : "promoção, validade, prateleira"} />
        </Field>
        {profile.features.imei && category === "APARELHO" && (
          <>
            <Field label="IMEI 1">
              <Input name="imei1" inputMode="numeric" defaultValue={product?.imei1 || ""} placeholder="15 dígitos — único no estoque" />
            </Field>
            <Field label="IMEI 2">
              <Input name="imei2" inputMode="numeric" defaultValue={product?.imei2 || ""} placeholder="se tiver (dual chip)" />
            </Field>
            <Field label="Saúde da bateria (%)">
              <Input name="batteryHealth" type="number" min={0} max={100} defaultValue={product?.batteryHealth ?? ""} placeholder="Ex.: 89" />
            </Field>
            <Field label="Estado">
              <Select name="deviceCondition" defaultValue={product?.deviceCondition || "SEMINOVO"}>
                {Object.entries(DEVICE_CONDITIONS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            </Field>
            <Field label="Origem">
              <Select name="deviceOrigin" defaultValue={product?.deviceOrigin || "COMPRA"}>
                {Object.entries(DEVICE_ORIGINS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            </Field>
            <p className="text-xs text-muted sm:col-span-2">
              Aparelho é peça única pelo IMEI: duplicado é barrado, a busca do
              estoque/PDV acha pelo IMEI e a etiqueta pode sair com ele.
            </p>
          </>
        )}
      </div>

      <div className={cn("grid gap-4 sm:grid-cols-2", tab !== "precos" && "hidden")}>
        <Field label="Custo">
          <Input name="costPrice" type="number" step="0.01" defaultValue={product?.costPrice ?? 0} />
        </Field>
        <Field label="Venda (varejo)">
          <Input name="salePrice" type="number" step="0.01" defaultValue={product?.salePrice ?? 0} />
        </Field>
        <Field label="Atacado">
          <Input name="wholesalePrice" type="number" step="0.01" defaultValue={product?.wholesalePrice ?? 0} />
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
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        </Field>
      </div>

      {canFiscal && (
        <div className={cn(tab !== "fiscal" && "hidden")}>
          {!fiscalEnabled && (
            <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
              Módulo fiscal desligado: estes campos são opcionais e não
              travam o cadastro. Ligue na Área Fiscal quando for emitir.
            </p>
          )}
          <p className="mb-3 text-xs text-muted">
            Para emitir nota, o item precisa destes dados. Campo vazio usa o
            padrão da loja (Área Fiscal → Padrões da loja) — só o NCM é
            sempre do produto. Confira códigos e alíquotas com o contador.
          </p>
          <div className="mb-4 rounded-2xl border border-line/70 p-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Modelo do ramo
            </p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <Field label="Categoria do produto">
                <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
                  <option value="">Escolha um modelo…</option>
                  {TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} · NCM {t.ncm}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="flex h-10 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={templateSt}
                  onChange={(e) => setTemplateSt(e.target.checked)}
                />
                Tem substituição tributária (ST)
              </label>
              <Button type="button" variant="outline" size="sm" onClick={applyTemplate} disabled={!template}>
                Aplicar modelo
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                conferir com contador ou XML do fornecedor
              </span>{" "}
              NCM sugerido e editável — o XML da compra manda no cadastro real.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="NCM (8 dígitos) *">
              <Input name="ncm" value={ncm} onChange={(e) => setNcm(e.target.value)} placeholder="85176259" inputMode="numeric" />
            </Field>
            <Field label="CEST (se tiver ST)">
              <Input name="cest" defaultValue={product?.cest || ""} placeholder="7 dígitos" inputMode="numeric" />
            </Field>
            <Field label="CFOP">
              <Input name="cfop" value={cfop} onChange={(e) => setCfop(e.target.value)} placeholder="padrão da loja" inputMode="numeric" />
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
              <Input name="csosn" value={csosn} onChange={(e) => setCsosn(e.target.value)} placeholder="padrão da loja" inputMode="numeric" />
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
              <Input name="unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="UN" />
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
      )}

      <div className="mt-5">
        <Button type="submit">Salvar produto</Button>
      </div>
    </form>
  );
}
