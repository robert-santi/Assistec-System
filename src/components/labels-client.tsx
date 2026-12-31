"use client";

// Etiquetas de produto personalizáveis com modelos salvos (pedidos do
// Robert, 2026-12-20): cada loja tem impressora e etiqueta diferentes.
// Personalização completa — largura, altura, colunas, espaçamentos,
// margens e tamanho das fontes — com modelos nomeados salvos neste
// computador (localStorage versionado, como o tema). Modelos de fábrica:
// térmicas de rolo (1 coluna) e folha A4 adesiva (várias colunas).
// Imprimir/salvar gera documento PDF próprio no tamanho exato do modelo
// (correção 27/12/2026: imprimir a tela do app fazia o rolo
// girar sem sair etiqueta e o PDF saía minúsculo). Prévia em tamanho real.
import { useEffect, useMemo, useState } from "react";
import { Button, Input, Select } from "./ui";
import { Barcode } from "./barcode";

export type LabelProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  imei?: string | null;
  price: string;
};

export type LabelModel = {
  id: string;
  name: string;
  factory?: boolean;
  mode: "rolo" | "folha"; // rolo térmico ou folha A4 adesiva
  widthMm: number;
  heightMm: number;
  columns: number;
  gapXMm: number; // espaço horizontal entre etiquetas
  gapYMm: number; // espaço vertical entre etiquetas
  marginTopMm: number;
  marginLeftMm: number;
  nameFontPt: number; // 0 = automático pela altura
  priceFontPt: number; // 0 = automático
};

const FACTORY: LabelModel[] = [
  // Padrão: cabe na área imprimível (~48 mm) da térmica de 58 mm.
  { id: "fab-40x30", name: "40 × 30 mm — térmica 58 mm (padrão)", factory: true, mode: "rolo", widthMm: 40, heightMm: 30, columns: 1, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-50x30", name: "50 × 30 mm — térmica 80 mm", factory: true, mode: "rolo", widthMm: 50, heightMm: 30, columns: 1, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-60x40", name: "60 × 40 mm — térmica 80 mm", factory: true, mode: "rolo", widthMm: 60, heightMm: 40, columns: 1, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-33x22x3", name: "33 × 22 mm — rolo largo, 3 colunas (103 mm)", factory: true, mode: "rolo", widthMm: 33, heightMm: 22, columns: 3, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-100x50", name: "100 × 50 mm — impressora de etiquetas larga", factory: true, mode: "rolo", widthMm: 100, heightMm: 50, columns: 1, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-100x150", name: "100 × 150 mm — envio, impressora larga", factory: true, mode: "rolo", widthMm: 100, heightMm: 150, columns: 1, gapXMm: 2, gapYMm: 0, marginTopMm: 0, marginLeftMm: 0, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-a4-63x38", name: "Folha A4 — 63 × 38 mm, 3 colunas", factory: true, mode: "folha", widthMm: 63, heightMm: 38, columns: 3, gapXMm: 2.5, gapYMm: 3, marginTopMm: 8, marginLeftMm: 6.5, nameFontPt: 0, priceFontPt: 0 },
  { id: "fab-a4-99x38", name: "Folha A4 — 99 × 38 mm, 2 colunas", factory: true, mode: "folha", widthMm: 99, heightMm: 38, columns: 2, gapXMm: 3, gapYMm: 3, marginTopMm: 8, marginLeftMm: 5, nameFontPt: 0, priceFontPt: 0 },
];

const STORAGE_KEY = "assistec-label-models-v1";
const OLD_KEY = "assistec-label-size";

type Stored = { models: LabelModel[]; selectedId: string; copies: number };

const clamp = (v: number, min: number, max: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

function sanitize(m: Partial<LabelModel>, fallback: LabelModel): LabelModel {
  return {
    id: String(m.id || fallback.id),
    name: String(m.name || fallback.name).slice(0, 60),
    factory: !!m.factory,
    mode: m.mode === "folha" ? "folha" : "rolo",
    widthMm: clamp(Number(m.widthMm), 15, 210, fallback.widthMm),
    heightMm: clamp(Number(m.heightMm), 10, 300, fallback.heightMm),
    columns: Math.round(clamp(Number(m.columns), 1, 8, fallback.columns)),
    gapXMm: clamp(Number(m.gapXMm), 0, 30, fallback.gapXMm),
    gapYMm: clamp(Number(m.gapYMm), 0, 30, fallback.gapYMm),
    marginTopMm: clamp(Number(m.marginTopMm), 0, 50, fallback.marginTopMm),
    marginLeftMm: clamp(Number(m.marginLeftMm), 0, 50, fallback.marginLeftMm),
    nameFontPt: clamp(Number(m.nameFontPt) || 0, 0, 40, 0),
    priceFontPt: clamp(Number(m.priceFontPt) || 0, 0, 60, 0),
  };
}

function loadStored(): Stored {
  const fallback: Stored = { models: [], selectedId: FACTORY[0].id, copies: 1 };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stored>;
      const models = Array.isArray(parsed.models)
        ? parsed.models
            .filter((m) => m && !m.factory)
            .map((m) => sanitize(m, FACTORY[0]))
        : [];
      const all = [...FACTORY, ...models];
      const selectedId = all.some((m) => m.id === parsed.selectedId)
        ? String(parsed.selectedId)
        : FACTORY[0].id;
      return {
        models,
        selectedId,
        copies: Math.round(clamp(Number(parsed.copies), 1, 50, 1)),
      };
    }
    // Migração do formato antigo (só tamanho): vira modelo salvo.
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const p = JSON.parse(old) as { preset?: string; widthMm?: number; heightMm?: number; copies?: number };
      if (p.preset === "custom" && p.widthMm && p.heightMm) {
        const migrated = sanitize(
          { id: "meu-modelo-migrado", name: `Meu modelo ${p.widthMm} × ${p.heightMm} mm`, widthMm: p.widthMm, heightMm: p.heightMm },
          FACTORY[0]
        );
        return { models: [migrated], selectedId: migrated.id, copies: Math.round(clamp(Number(p.copies), 1, 50, 1)) };
      }
      return { ...fallback, copies: Math.round(clamp(Number(p.copies), 1, 50, 1)) };
    }
  } catch {
    /* localStorage indisponível/corrompido: modelos de fábrica */
  }
  return fallback;
}

export function LabelsClient({ products, shopName }: { products: LabelProduct[]; shopName: string }) {
  const [stored, setStored] = useState<Stored>({ models: [], selectedId: FACTORY[0].id, copies: 1 });
  const [draft, setDraft] = useState<LabelModel>(FACTORY[0]);
  const [dirty, setDirty] = useState(false);
  const [ready, setReady] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const s = loadStored();
    setStored(s);
    const all = [...FACTORY, ...s.models];
    setDraft(all.find((m) => m.id === s.selectedId) || FACTORY[0]);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch {
      /* vale só nesta sessão */
    }
  }, [stored, ready]);

  const allModels = useMemo(() => [...FACTORY, ...stored.models], [stored.models]);
  const labels = useMemo(
    () =>
      products.flatMap((p) =>
        Array.from({ length: stored.copies }, (_, i) => ({ ...p, key: `${p.id}-${i}` }))
      ),
    [products, stored.copies]
  );

  const edit = (patch: Partial<LabelModel>) => {
    setDraft((d) => sanitize({ ...d, ...patch }, d));
    setDirty(true);
    setFeedback("");
  };

  const selectModel = (id: string) => {
    const model = allModels.find((m) => m.id === id);
    if (!model) return;
    setDraft(model);
    setDirty(false);
    setSaveName(model.factory ? "" : model.name);
    setStored((s) => ({ ...s, selectedId: id }));
    setFeedback("");
  };

  const saveModel = () => {
    const name = (saveName.trim() || draft.name).slice(0, 60);
    if (!name) {
      setFeedback("Dê um nome ao modelo para salvar.");
      return;
    }
    // Mesmo nome de modelo meu = atualiza; senão cria novo.
    const existing = stored.models.find(
      (m) => m.name.toLowerCase() === name.toLowerCase() || m.id === draft.id
    );
    const saved: LabelModel = {
      ...draft,
      id: existing ? existing.id : `meu-${Date.now()}`,
      name,
      factory: false,
    };
    setStored((s) => ({
      ...s,
      models: existing
        ? s.models.map((m) => (m.id === existing.id ? saved : m))
        : [...s.models, saved],
      selectedId: saved.id,
    }));
    setDraft(saved);
    setDirty(false);
    setFeedback(`Modelo "${name}" salvo neste computador.`);
  };

  const deleteModel = () => {
    if (draft.factory) return;
    setStored((s) => ({
      ...s,
      models: s.models.filter((m) => m.id !== draft.id),
      selectedId: FACTORY[0].id,
    }));
    setDraft(FACTORY[0]);
    setDirty(false);
    setSaveName("");
    setFeedback("Modelo excluído.");
  };

  const m = draft;
  // Largura total da página/rolo e altura de cada linha impressa.
  const pageWidthMm = m.marginLeftMm * 2 + m.columns * m.widthMm + (m.columns - 1) * m.gapXMm;
  const rowHeightMm = m.marginTopMm * 2 + m.heightMm + m.gapYMm;
  const namePt = m.nameFontPt > 0 ? m.nameFontPt : Math.max(7, Math.min(16, m.heightMm * 0.32));
  const pricePt = m.priceFontPt > 0 ? m.priceFontPt : Math.max(9, Math.min(22, m.heightMm * 0.45));
  const codePt = Math.max(7, Math.min(18, m.heightMm * 0.38));

  const pdfUrl = (download: boolean) => {
    const q = new URLSearchParams({
      ids: products.map((p) => p.id).join(","),
      copies: String(stored.copies),
      mode: m.mode,
      w: String(m.widthMm), h: String(m.heightMm), cols: String(m.columns),
      gx: String(m.gapXMm), gy: String(m.gapYMm),
      mt: String(m.marginTopMm), ml: String(m.marginLeftMm),
      nf: String(m.nameFontPt), pf: String(m.priceFontPt),
      ...(download ? { download: "1" } : {}),
    });
    return `/api/pdf/etiquetas?${q.toString()}`;
  };

  const numField = (
    label: string,
    value: number,
    onChange: (v: number) => void,
    opts: { min?: number; max?: number; step?: number; hint?: string } = {}
  ) => (
    <label className="w-28">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <Input
        type="number"
        min={opts.min ?? 0}
        max={opts.max ?? 300}
        step={opts.step ?? 0.5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {opts.hint && <span className="mt-0.5 block text-[10px] text-muted">{opts.hint}</span>}
    </label>
  );

  return (
    <div>

      <div className="no-print mb-4 rounded-2xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-4 shadow-[var(--card-shadow)]">
        <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Modelo de etiqueta
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1">
            <span className="mb-1 block text-xs text-muted">
              Modelo salvo {dirty && "(alterado — salve para guardar)"}
            </span>
            <Select value={draft.id} onChange={(e) => selectModel(e.target.value)}>
              <optgroup label="De fábrica">
                {FACTORY.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </optgroup>
              {stored.models.length > 0 && (
                <optgroup label="Meus modelos">
                  {stored.models.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </optgroup>
              )}
            </Select>
          </label>
          <label className="w-44">
            <span className="mb-1 block text-xs text-muted">Tipo de papel</span>
            <Select value={m.mode} onChange={(e) => edit({ mode: e.target.value as LabelModel["mode"] })}>
              <option value="rolo">Rolo térmico</option>
              <option value="folha">Folha A4 adesiva</option>
            </Select>
          </label>
          <label className="w-28">
            <span className="mb-1 block text-xs text-muted">Cópias de cada</span>
            <Input
              type="number" min={1} max={50} step={1} value={stored.copies}
              onChange={(e) =>
                setStored((s) => ({ ...s, copies: Math.round(clamp(Number(e.target.value), 1, 50, 1)) }))
              }
            />
          </label>
        </div>

        <p className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Personalizar
        </p>
        <div className="flex flex-wrap items-end gap-3">
          {numField("Largura (mm)", m.widthMm, (v) => edit({ widthMm: v }), { min: 15, max: 210 })}
          {numField("Altura (mm)", m.heightMm, (v) => edit({ heightMm: v }), { min: 10, max: 300 })}
          {numField("Colunas", m.columns, (v) => edit({ columns: v }), { min: 1, max: 8, step: 1, hint: "etiquetas por linha" })}
          {numField("Espaço horiz. (mm)", m.gapXMm, (v) => edit({ gapXMm: v }), { max: 30, hint: "entre colunas" })}
          {numField("Espaço vert. (mm)", m.gapYMm, (v) => edit({ gapYMm: v }), { max: 30, hint: "entre linhas" })}
          {numField("Margem topo (mm)", m.marginTopMm, (v) => edit({ marginTopMm: v }), { max: 50 })}
          {numField("Margem lateral (mm)", m.marginLeftMm, (v) => edit({ marginLeftMm: v }), { max: 50 })}
          {numField("Fonte nome (pt)", m.nameFontPt, (v) => edit({ nameFontPt: v }), { max: 40, step: 1, hint: "0 = automática" })}
          {numField("Fonte preço (pt)", m.priceFontPt, (v) => edit({ priceFontPt: v }), { max: 60, step: 1, hint: "0 = automática" })}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="min-w-56 flex-1">
            <span className="mb-1 block text-xs text-muted">Nome do modelo</span>
            <Input
              value={saveName}
              placeholder={draft.factory ? "Ex.: Etiqueta da térmica do balcão" : draft.name}
              onChange={(e) => setSaveName(e.target.value)}
            />
          </label>
          <Button type="button" variant="secondary" onClick={saveModel}>
            Salvar modelo
          </Button>
          {!draft.factory && (
            <Button type="button" variant="danger" onClick={deleteModel}>
              Excluir modelo
            </Button>
          )}
          <Button type="button" onClick={() => window.open(pdfUrl(false), "_blank")}>
            Imprimir etiquetas
          </Button>
          <Button type="button" variant="secondary" onClick={() => window.open(pdfUrl(true), "_blank")}>
            Salvar PDF
          </Button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {m.mode === "rolo"
            ? `Rolo térmico: o documento sai com uma página por linha, de ${pageWidthMm.toFixed(1).replace(".", ",")} × ${rowHeightMm.toFixed(1).replace(".", ",")} mm (${m.columns} coluna(s) de ${m.widthMm} × ${m.heightMm} mm). No diálogo de impressão, deixe o papel da impressora nesse tamanho, escala 100% e margens nenhuma.`
            : `Folha A4 adesiva: grade de ${m.columns} coluna(s) de ${m.widthMm} × ${m.heightMm} mm, margens de ${m.marginTopMm} mm no topo e ${m.marginLeftMm} mm nas laterais. Ajuste margens e espaços até casar com a folha.`}{" "}
          Modelos salvos ficam neste computador.
        </p>
        {m.mode === "rolo" && pageWidthMm > 48 && pageWidthMm <= 72 && (
          <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
            Atenção: a largura total ({pageWidthMm.toFixed(0)} mm) passa da área imprimível da
            térmica de 58 mm (cerca de 48 mm) — nela a borda corta. Numa térmica de 80 mm
            (cerca de 72 mm úteis), cabe.
          </p>
        )}
        {m.mode === "rolo" && pageWidthMm > 72 && (
          <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
            Atenção: a largura total ({pageWidthMm.toFixed(0)} mm) passa também da área
            imprimível típica da térmica de 80 mm (cerca de 72 mm) — precisa de uma impressora
            de etiquetas mais larga, senão a borda corta.
          </p>
        )}
        {feedback && <p className="mt-2 text-xs font-semibold text-ok">{feedback}</p>}
      </div>

      <p className="no-print mb-2 text-xs text-muted">
        Prévia em tamanho real — {m.mode === "folha" ? "folha A4" : `rolo de ${pageWidthMm.toFixed(0)} mm`},{" "}
        {labels.length} etiqueta(s):
      </p>
      <div
        className="label-sheet overflow-x-auto rounded-md bg-white"
        style={{
          width: m.mode === "folha" ? "210mm" : `${pageWidthMm}mm`,
          maxWidth: "100%",
          padding: `${m.marginTopMm}mm ${m.marginLeftMm}mm`,
        }}
      >
        {Array.from({ length: Math.ceil(labels.length / m.columns) }, (_, row) => (
          <div
            key={row}
            className="label-row grid"
            style={{
              gridTemplateColumns: `repeat(${m.columns}, ${m.widthMm}mm)`,
              columnGap: `${m.gapXMm}mm`,
              marginBottom: row < Math.ceil(labels.length / m.columns) - 1 ? `${m.gapYMm}mm` : 0,
            }}
          >
            {labels.slice(row * m.columns, (row + 1) * m.columns).map((p) => (
              <div
                key={p.key}
                className="label-item flex flex-col items-center justify-center overflow-hidden rounded-md border border-ink/60 bg-white px-2 py-1 text-center text-black"
                style={{ width: `${m.widthMm}mm`, height: `${m.heightMm}mm` }}
              >
                <p
                  className="font-semibold uppercase tracking-wide"
                  style={{ fontSize: `${Math.max(6, namePt * 0.65)}pt`, lineHeight: 1.1 }}
                >
                  {shopName}
                </p>
                <p className="mt-0.5 font-bold" style={{ fontSize: `${namePt}pt`, lineHeight: 1.1 }}>
                  {p.name}
                </p>
                <div style={{ width: "88%" }}>
                  <Barcode code={p.imei || p.barcode || p.sku} heightMm={Math.max(5, m.heightMm * 0.34)} />
                </div>
                <p className="font-mono tracking-[0.18em]" style={{ fontSize: `${codePt * 0.8}pt`, lineHeight: 1.15 }}>
                  {p.imei || p.barcode || p.sku}
                </p>
                <p style={{ fontSize: `${Math.max(6, namePt * 0.7)}pt`, lineHeight: 1.1 }}>
                  {p.imei ? `IMEI · SKU ${p.sku}` : `SKU ${p.sku}`}
                </p>
                <p className="font-bold" style={{ fontSize: `${pricePt}pt`, lineHeight: 1.1 }}>
                  {p.price}
                </p>
              </div>
            ))}
          </div>
        ))}
      </div>
      {products.length === 0 && (
        <p className="text-sm text-muted">Nenhum produto ativo para etiquetar.</p>
      )}
    </div>
  );
}
