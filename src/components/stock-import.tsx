"use client";

import {
  confirmNfeImport,
  confirmSpreadsheetImport,
  previewNfeImport,
  previewSpreadsheetImport,
  type ImportPreviewItem,
  type SheetPreviewItem,
} from "@/lib/actions/import-products";
import { money } from "@/lib/format";
import { Badge, Button, Input } from "./ui";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Row = ImportPreviewItem & {
  /** Nome editável (só usado quando o produto é novo). */
  editName: string;
  saleText: string;
  manual: boolean;
};

type SheetRowState = SheetPreviewItem & { saleText: string };

type NfeMeta = {
  key: string;
  number: string;
  series: string;
  supplierName: string;
  supplierDoc: string;
  totalValue: number;
  existingSupplier: { id: string; name: string } | null;
};

function formatDoc(doc: string) {
  const d = doc.replace(/\D/g, "");
  if (d.length === 14)
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return doc;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const toText = (n: number) => n.toFixed(2).replace(".", ",");

function parseMoney(text: string) {
  const s = text.trim().replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

function Situation({ row }: { row: ImportPreviewItem }) {
  if (row.productId) {
    return (
      <div className="space-y-1">
        <Badge color="sky">Já cadastrado</Badge>
        <p className="text-xs text-muted">
          somar {row.qty} ao estoque atual {row.existingStock}
          {row.existingName && row.existingName !== row.name ? ` · ${row.existingName}` : ""}
        </p>
      </div>
    );
  }
  return <Badge color="emerald">Produto novo</Badge>;
}

function Modal({
  title,
  subtitle,
  children,
  footer,
  onClose,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl border border-line bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] shadow-[var(--card-shadow)]">
        <div className="flex items-start justify-between gap-4 border-b border-line/70 px-5 py-4">
          <div>
            <h2 className="display text-lg text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Fechar
          </Button>
        </div>
        <div className="overflow-auto px-5 py-4">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 px-5 py-4">
          {footer}
        </div>
      </div>
    </div>
  );
}

const thCls =
  "px-3 py-2 text-left text-[11px] font-bold uppercase tracking-[0.12em] text-muted";
const tdCls = "px-3 py-2.5 align-top text-sm text-ink";

export function StockImport() {
  const router = useRouter();
  const nfeInput = useRef<HTMLInputElement>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "nfe" | "sheet" | "confirm">("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [nfe, setNfe] = useState<NfeMeta | null>(null);
  const [supplierNameEdit, setSupplierNameEdit] = useState("");
  const [registerSupplier, setRegisterSupplier] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [markup, setMarkup] = useState("50");

  const [sheetRows, setSheetRows] = useState<SheetRowState[] | null>(null);

  async function onPickNfe(file: File) {
    setBusy("nfe");
    setMsg("");
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await previewNfeImport(fd);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNfe(res.nfe);
      setSupplierNameEdit(res.nfe.supplierName);
      setRegisterSupplier(true);
      setMarkup("50");
      setRows(
        res.nfe.items.map((item) => ({
          ...item,
          editName: item.name,
          saleText: toText(
            item.productId && item.existingSalePrice
              ? item.existingSalePrice
              : round2(item.costPrice * 1.5)
          ),
          manual: false,
        }))
      );
    } catch {
      setError("Não foi possível ler o arquivo. Tente de novo.");
    } finally {
      setBusy("");
      if (nfeInput.current) nfeInput.current.value = "";
    }
  }

  function applyMarkup() {
    const pct = parseMoney(markup);
    if (pct === null) return;
    setRows((prev) =>
      prev.map((r) =>
        r.manual ? r : { ...r, saleText: toText(round2(r.costPrice * (1 + pct / 100))) }
      )
    );
  }

  async function onConfirmNfe() {
    if (!nfe) return;
    const items = rows.map((r) => ({
      productId: r.productId,
      name: r.productId ? r.name : r.editName.trim() || r.name,
      supplierCode: r.supplierCode,
      barcode: r.barcode,
      ncm: r.ncm,
      cest: r.cest,
      gtinTax: r.gtinTax,
      taxUnit: r.taxUnit,
      origin: r.origin,
      unit: r.unit,
      qty: r.qty,
      costPrice: r.costPrice,
      salePrice: parseMoney(r.saleText) ?? 0,
    }));
    setBusy("confirm");
    setError("");
    try {
      const res = await confirmNfeImport({
        ...nfe,
        supplierName: supplierNameEdit.trim() || nfe.supplierName,
        registerSupplier,
        items,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNfe(null);
      setRows([]);
      setMsg(
        `NF-e ${nfe.number} importada: ${res.created} produto(s) novo(s), ${res.updated} atualizado(s) no estoque.${
          res.supplierCreated ? " Fornecedor cadastrado a partir da nota." : ""
        }`
      );
      router.refresh();
    } catch {
      setError("Não foi possível gravar a importação. Tente de novo.");
    } finally {
      setBusy("");
    }
  }

  async function onPickSheet(file: File) {
    setBusy("sheet");
    setMsg("");
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await previewSpreadsheetImport(fd);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSheetRows(
        res.items.map((item) => ({
          ...item,
          saleText:
            item.sheetSalePrice !== null
              ? toText(item.sheetSalePrice)
              : item.existingSalePrice
                ? toText(item.existingSalePrice)
                : "",
        }))
      );
    } catch {
      setError("Não foi possível ler a planilha. Tente de novo.");
    } finally {
      setBusy("");
      if (sheetInput.current) sheetInput.current.value = "";
    }
  }

  async function onConfirmSheet() {
    if (!sheetRows) return;
    const valid = sheetRows.filter((r) => r.errors.length === 0);
    setBusy("confirm");
    setError("");
    try {
      const res = await confirmSpreadsheetImport(
        valid.map((r) => ({
          productId: r.productId,
          sku: r.sku,
          name: r.name,
          barcode: r.barcode,
          category: r.category,
          qty: r.qty,
          costPrice: r.costPrice > 0 ? r.costPrice : null,
          salePrice: r.saleText.trim() ? parseMoney(r.saleText) : null,
        }))
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSheetRows(null);
      setMsg(
        `Planilha importada: ${res.created} produto(s) novo(s), ${res.updated} atualizado(s) no estoque.`
      );
      router.refresh();
    } catch {
      setError("Não foi possível gravar a importação. Tente de novo.");
    } finally {
      setBusy("");
    }
  }

  const sheetValid = sheetRows?.filter((r) => r.errors.length === 0).length ?? 0;
  const sheetInvalid = (sheetRows?.length ?? 0) - sheetValid;

  return (
    <div className="space-y-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Importar estoque
      </p>

      <div className="space-y-2">
        <p className="text-sm font-medium text-ink">Nota do fornecedor (XML da NF-e)</p>
        <p className="text-xs leading-relaxed text-muted">
          Abre a conferência com todos os produtos da nota antes de gravar: você define o
          aumento sobre o custo ou o preço de cada item. Produto já cadastrado só soma a
          quantidade.
        </p>
        <input
          ref={nfeInput}
          type="file"
          accept=".xml,application/xml,text/xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onPickNfe(f);
          }}
        />
        <Button size="sm" disabled={busy !== ""} onClick={() => nfeInput.current?.click()}>
          {busy === "nfe" ? "Lendo nota…" : "Importar XML da NF-e"}
        </Button>
      </div>

      <div className="space-y-2 border-t border-line/60 pt-4">
        <p className="text-sm font-medium text-ink">Planilha (Excel ou CSV)</p>
        <p className="text-xs leading-relaxed text-muted">
          Para migrar de outro sistema ou de uma planilha. Mostra a prévia com erros por
          linha antes de confirmar.{" "}
          <a
            href="/api/estoque/exportar?formato=modelo"
            className="font-semibold text-brass hover:underline"
          >
            Baixar modelo de planilha
          </a>
        </p>
        <input
          ref={sheetInput}
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onPickSheet(f);
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== ""}
          onClick={() => sheetInput.current?.click()}
        >
          {busy === "sheet" ? "Lendo planilha…" : "Importar planilha"}
        </Button>
      </div>

      {msg && <p className="text-sm font-medium text-emerald-400">{msg}</p>}
      {error && !nfe && !sheetRows && <p className="text-sm text-rose-400">{error}</p>}

      {nfe && (
        <Modal
          title={`Conferir NF-e ${nfe.number}${nfe.series ? ` · série ${nfe.series}` : ""}`}
          subtitle={`${nfe.supplierName || "Fornecedor"}${nfe.supplierDoc ? ` · ${nfe.supplierDoc}` : ""} · total da nota ${money(nfe.totalValue)} · nada foi gravado ainda`}
          onClose={() => setNfe(null)}
          footer={
            <>
              {error && <p className="mr-auto text-sm text-rose-400">{error}</p>}
              <Button variant="ghost" onClick={() => setNfe(null)} disabled={busy === "confirm"}>
                Cancelar
              </Button>
              <Button onClick={onConfirmNfe} disabled={busy === "confirm"}>
                {busy === "confirm" ? "Gravando…" : `Confirmar entrada de ${rows.length} item(ns)`}
              </Button>
            </>
          }
        >
          <div className="mb-4 rounded-xl border border-line/70 bg-paper-2/60 px-4 py-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              Emitente da nota (fornecedor)
            </p>
            {nfe.existingSupplier ? (
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                <Badge color="sky">Já cadastrado</Badge>
                <span className="font-medium">{nfe.existingSupplier.name}</span>
                {nfe.supplierDoc && (
                  <span className="text-muted">· {formatDoc(nfe.supplierDoc)}</span>
                )}
                <span className="text-xs text-muted">
                  Os produtos entram vinculados a este fornecedor.
                </span>
              </p>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-64 flex-1">
                  <span className="mb-1 block text-xs text-muted">
                    Nome do fornecedor{nfe.supplierDoc ? ` · ${formatDoc(nfe.supplierDoc)}` : ""}
                  </span>
                  <Input
                    value={supplierNameEdit}
                    onChange={(e) => setSupplierNameEdit(e.target.value)}
                    className="h-9"
                    aria-label="Nome do fornecedor (emitente da nota)"
                  />
                </label>
                <label className="flex items-center gap-2 pb-1.5 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={registerSupplier}
                    onChange={(e) => setRegisterSupplier(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brass)]"
                  />
                  Cadastrar fornecedor
                </label>
                <p className="w-full text-xs text-muted">
                  {registerSupplier
                    ? "Ao confirmar, o emitente entra no cadastro de fornecedores e os produtos ficam vinculados a ele."
                    : "Sem cadastrar: os produtos entram no estoque sem fornecedor vinculado."}
                </p>
              </div>
            )}
          </div>

          <div className="mb-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                Aumento sobre o custo (%)
              </label>
              <div className="flex items-center gap-2">
                <Input
                  value={markup}
                  onChange={(e) => setMarkup(e.target.value)}
                  inputMode="decimal"
                  className="h-9 w-24"
                  aria-label="Percentual de aumento sobre o custo"
                />
                <Button size="sm" variant="outline" onClick={applyMarkup}>
                  Aplicar em todos
                </Button>
              </div>
            </div>
            <p className="pb-1 text-xs text-muted">
              Preço editado manualmente numa linha não é sobrescrito pelo percentual.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line/70">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr className="border-b border-line/70 bg-paper-2/60">
                  <th className={thCls}>Produto da nota</th>
                  <th className={thCls}>Situação</th>
                  <th className={thCls}>Qtd.</th>
                  <th className={thCls}>Custo unit.</th>
                  <th className={thCls}>Venda atual</th>
                  <th className={thCls}>Preço de venda (R$)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b border-line/40 last:border-0">
                    <td className={tdCls}>
                      {r.productId ? (
                        <p className="font-medium">{r.name}</p>
                      ) : (
                        <Input
                          value={r.editName}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((row, j) =>
                                j === i ? { ...row, editName: e.target.value } : row
                              )
                            )
                          }
                          className="h-9 min-w-56"
                          aria-label="Nome do produto novo"
                        />
                      )}
                      <p className="mt-1 text-xs text-muted">
                        {r.barcode ? `EAN ${r.barcode}` : "sem código de barras"}
                        {r.supplierCode ? ` · cód. fornecedor ${r.supplierCode}` : ""}
                        {r.ncm ? ` · NCM ${r.ncm}` : ""}
                      </p>
                    </td>
                    <td className={tdCls}>
                      <Situation row={r} />
                    </td>
                    <td className={tdCls}>
                      {r.qty} <span className="text-xs text-muted">{r.unit}</span>
                    </td>
                    <td className={tdCls}>{money(r.costPrice)}</td>
                    <td className={tdCls}>
                      {r.existingSalePrice ? money(r.existingSalePrice) : "—"}
                    </td>
                    <td className={tdCls}>
                      <Input
                        value={r.saleText}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((row, j) =>
                              j === i ? { ...row, saleText: e.target.value, manual: true } : row
                            )
                          )
                        }
                        inputMode="decimal"
                        className="h-9 w-28"
                        aria-label={`Preço de venda de ${r.name}`}
                      />
                      {r.manual && <p className="mt-1 text-[11px] text-muted">manual</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {sheetRows && (
        <Modal
          title="Conferir importação da planilha"
          subtitle={`${sheetValid} linha(s) válida(s)${sheetInvalid ? ` · ${sheetInvalid} com erro (ficam de fora)` : ""} · nada foi gravado ainda`}
          onClose={() => setSheetRows(null)}
          footer={
            <>
              {error && <p className="mr-auto text-sm text-rose-400">{error}</p>}
              <Button variant="ghost" onClick={() => setSheetRows(null)} disabled={busy === "confirm"}>
                Cancelar
              </Button>
              <Button onClick={onConfirmSheet} disabled={busy === "confirm" || sheetValid === 0}>
                {busy === "confirm" ? "Gravando…" : `Confirmar importação de ${sheetValid} item(ns)`}
              </Button>
            </>
          }
        >
          <div className="overflow-x-auto rounded-xl border border-line/70">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr className="border-b border-line/70 bg-paper-2/60">
                  <th className={thCls}>Linha</th>
                  <th className={thCls}>Produto</th>
                  <th className={thCls}>Situação</th>
                  <th className={thCls}>Qtd.</th>
                  <th className={thCls}>Custo</th>
                  <th className={thCls}>Preço de venda (R$)</th>
                </tr>
              </thead>
              <tbody>
                {sheetRows.map((r, i) => (
                  <tr
                    key={i}
                    className={`border-b border-line/40 last:border-0 ${r.errors.length ? "bg-rose-500/5 opacity-70" : ""}`}
                  >
                    <td className={tdCls}>{r.line}</td>
                    <td className={tdCls}>
                      <p className="font-medium">{r.name || "—"}</p>
                      {r.errors.length > 0 ? (
                        <p className="mt-1 text-xs font-medium text-rose-400">
                          Erro: {r.errors.join(", ")}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-muted">
                          {r.barcode ? `EAN ${r.barcode}` : "sem código de barras"}
                          {r.sku ? ` · SKU ${r.sku}` : ""}
                        </p>
                      )}
                    </td>
                    <td className={tdCls}>
                      {r.errors.length ? <Badge color="rose">Não importa</Badge> : <Situation row={r} />}
                    </td>
                    <td className={tdCls}>{r.qty}</td>
                    <td className={tdCls}>{r.costPrice > 0 ? money(r.costPrice) : "—"}</td>
                    <td className={tdCls}>
                      <Input
                        value={r.saleText}
                        disabled={r.errors.length > 0}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev
                              ? prev.map((row, j) =>
                                  j === i ? { ...row, saleText: e.target.value } : row
                                )
                              : prev
                          )
                        }
                        inputMode="decimal"
                        className="h-9 w-28"
                        aria-label={`Preço de venda de ${r.name}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
    </div>
  );
}
