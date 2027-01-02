"use client";

// PDV do caixa: busca por nome/código/SKU/IMEI, desconto em campo
// próprio (sem prompt), pagamento múltiplo com troco só no dinheiro e
// atalhos de teclado documentados na tela:
// F2 busca · F4 desconto · F6 pagamento · F9 finalizar.
import { branchProfile } from "@/lib/branch";
import { checkoutSale } from "@/lib/actions/cash";
import { Field, Input } from "@/components/ui";
import { money } from "@/lib/format";
import { parseBrNumber } from "@/lib/spreadsheet";
import { DEVICE_CONDITIONS } from "@/lib/constants";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Prod = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  salePrice: number;
  stock: number;
  category?: string;
  imei1?: string | null;
  imei2?: string | null;
  batteryHealth?: number | null;
  deviceCondition?: string | null;
};

const PAY_BTNS = [
  { id: "DINHEIRO", label: "Dinheiro", icon: "💵" },
  { id: "PIX", label: "Pix", icon: "⚡" },
  { id: "DEBITO", label: "Débito", icon: "💳" },
  { id: "CREDITO", label: "Crédito", icon: "💳" },
] as const;

// Ícone do produto/categoria como no protótipo aprovado: pelo nome
// primeiro (capa, película, carregador…), depois pela categoria do
// ramo (reparo, serralheria, ferragem, banho e tosa), com fallback.
export function productIcon(name: string, category?: string): string {
  const n = name.toLowerCase();
  if (/pel[ií]cula|vidro temperado/.test(n)) return "🛡️";
  if (/carregador|fonte|adaptador/.test(n)) return "🔌";
  if (/fone|headset|airpod|earbud/.test(n)) return "🎧";
  if (/cabo|bateria|power ?bank/.test(n)) return "🔋";
  if (/rel[oó]gio|smartwatch|pulseira/.test(n)) return "⌚";
  if (/caixa de som|som port[aá]til|speaker/.test(n)) return "🔊";
  if (/capa|case|capinha/.test(n)) return "📱";
  if (/tela|display|touch/.test(n)) return "📲";
  if (/banho|tosa|pet|ra[cç][aã]o/.test(n)) return "🐾";
  if (/port[aã]o|grade|solda|estrutura/.test(n)) return "🏗️";
  if (/parafuso|prego|ferramenta|chave/.test(n)) return "🔨";
  const c = (category || "").toLowerCase();
  if (c === "aparelho") return "📱";
  if (c === "peca" || c === "reparo") return "🔧";
  if (c === "acessorio") return "🎧";
  if (c === "insumo") return "🧰";
  if (c.includes("banho")) return "🐾";
  if (c.includes("serralheria")) return "🏗️";
  if (c.includes("ferragem")) return "🔨";
  return "📦";
}

const CATEGORY_LABELS: Record<string, string> = {
  PECA: "Peças", ACESSORIO: "Acessórios", INSUMO: "Insumos", APARELHO: "Aparelhos",
};

type PayRow = { method: string; amount: string; received: string };

const SHORTCUTS = "Atalhos: F2 buscar · F4 desconto · F6 pagamento · F9 finalizar";

export function CaixaPos({
  products,
  customers,
  pixKey,
  branch,
}: {
  products: Prod[];
  customers: { id: string; name: string }[];
  pixKey: string;
  branch?: string;
}) {
  const profile = branchProfile(branch);
  const [cart, setCart] = useState<{ id: string; qty: number }[]>([]);
  const [code, setCode] = useState("");
  const [filter, setFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [msg, setMsg] = useState("");
  const [step, setStep] = useState<"venda" | "pagamento">("venda");
  const [customerId, setCustomerId] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [openSale, setOpenSale] = useState(false);
  const [installments, setInstallments] = useState(1);
  const [payRows, setPayRows] = useState<PayRow[]>([
    { method: "PIX", amount: "", received: "" },
  ]);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);

  const lines = useMemo(
    () =>
      cart
        .map((c) => {
          const p = products.find((x) => x.id === c.id);
          if (!p) return null;
          return { ...p, qty: c.qty, total: c.qty * p.salePrice };
        })
        .filter(Boolean) as (Prod & { qty: number; total: number })[],
    [cart, products]
  );
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const discount = Math.min(
    subtotal,
    Math.max(0, parseBrNumber(discountText) ?? 0)
  );
  const total = Math.max(0, subtotal - discount);
  const qtd = lines.reduce((s, l) => s + l.qty, 0);
  const categories = [...new Set(products.map((p) => p.category || "").filter(Boolean))];
  const catalog = products.filter((p) => {
    if (catFilter && p.category !== catFilter) return false;
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    const digits = q.replace(/\D/g, "");
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode || "").includes(q) ||
      (digits.length >= 4 &&
        ((p.imei1 || "").includes(digits) || (p.imei2 || "").includes(digits)))
    );
  });

  const paidSum = payRows.reduce(
    (s, r) => s + (parseBrNumber(r.amount) ?? 0),
    0
  );
  const remaining = Math.round((total - paidSum) * 100) / 100;
  const cashRow = payRows.find((r) => r.method === "DINHEIRO");
  const change = cashRow
    ? Math.max(
        0,
        (parseBrNumber(cashRow.received) ?? 0) -
          (parseBrNumber(cashRow.amount) ?? 0)
      )
    : 0;

  function addProduct(p: Prod) {
    if (p.stock <= 0) {
      setMsg(`${p.name} sem estoque.`);
      return;
    }
    // Aparelho é peça única: nunca entra 2x na mesma venda.
    if (p.category === "APARELHO" && cart.some((i) => i.id === p.id)) {
      setMsg("Este aparelho já está na venda (peça única pelo IMEI).");
      return;
    }
    setCart((prev) => {
      const hit = prev.find((i) => i.id === p.id);
      const nextQty = (hit?.qty || 0) + 1;
      if (nextQty > p.stock) {
        setMsg("Estoque insuficiente.");
        return prev;
      }
      if (hit) return prev.map((i) => (i.id === p.id ? { ...i, qty: nextQty } : i));
      return [...prev, { id: p.id, qty: 1 }];
    });
    setMsg("");
  }

  function addCode(raw: string) {
    const q = raw.trim();
    if (!q) return;
    const digits = q.replace(/\D/g, "");
    const p = products.find(
      (x) =>
        x.barcode === q ||
        x.sku.toLowerCase() === q.toLowerCase() ||
        x.name.toLowerCase() === q.toLowerCase() ||
        (digits.length >= 14 && (x.imei1 === digits || x.imei2 === digits))
    );
    if (!p) {
      setMsg(profile.features.imei ? "Produto não encontrado (nome, código, SKU ou IMEI)." : "Produto não encontrado (nome, código ou SKU).");
      return;
    }
    addProduct(p);
    setCode("");
    searchRef.current?.focus();
  }

  const goPayment = useCallback(() => {
    if (!lines.length) {
      setMsg("Adicione ao menos um produto antes de pagar (F2 busca).");
      return;
    }
    setPayRows((rows) =>
      rows.length === 1 && !rows[0].amount
        ? [{ ...rows[0], amount: total.toFixed(2).replace(".", ",") }]
        : rows
    );
    setStep("pagamento");
  }, [lines.length, total]);

  const confirm = useCallback(async () => {
    if (openSale && !customerId) {
      setMsg(`Selecione o ${profile.customerSingular.toLowerCase()} para deixar em aberto.`);
      return;
    }
    if (!openSale && Math.abs(remaining) > 0.01) {
      setMsg(
        remaining > 0
          ? `Falta ${money(remaining)} para fechar o total.`
          : `Pagamento passa do total em ${money(-remaining)}.`
      );
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("paymentMethod", openSale ? "EM_ABERTO" : payRows.length > 1 ? "MULTIPLO" : payRows[0].method);
      fd.set("discount", String(discount));
      if (openSale) fd.set("installments", String(installments));
      fd.set(
        "itemsJson",
        JSON.stringify(cart.map((item) => ({ productId: item.id, qty: item.qty })))
      );
      if (!openSale) {
        fd.set(
          "paymentsJson",
          JSON.stringify(
            payRows
              .filter((r) => (parseBrNumber(r.amount) ?? 0) > 0)
              .map((r) => ({
                method: r.method,
                amount: parseBrNumber(r.amount) ?? 0,
                receivedAmount:
                  r.method === "DINHEIRO" && r.received
                    ? parseBrNumber(r.received)
                    : null,
              }))
          )
        );
      }
      if (customerId) fd.set("customerId", customerId);
      const result = await checkoutSale(fd);
      if (!result.ok) {
        setMsg(result.error);
        return;
      }
      const changeMsg = change > 0 ? ` Troco: ${money(change)}.` : "";
      setCart([]);
      setDiscountText("");
      setCustomerId("");
      setOpenSale(false);
      setPayRows([{ method: "PIX", amount: "", received: "" }]);
      setStep("venda");
      setMsg(`Venda registrada.${changeMsg}`);
      searchRef.current?.focus();
    } catch (e) {
      const raw = e instanceof Error ? e.message : "";
      setMsg(
        !raw || raw.includes("Minified React") || raw.includes("digest")
          ? "Não foi possível gravar a venda. Tente de novo."
          : raw
      );
    } finally {
      setBusy(false);
    }
  }, [openSale, customerId, remaining, payRows, discount, cart, change, installments]);

  // Atalhos do PDV. F2/F4/F6/F9 não conflitam com o Electron nem com
  // o navegador; preventDefault impede a ação padrão da tecla.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F2") {
        e.preventDefault();
        if (step === "venda") searchRef.current?.focus();
      } else if (e.key === "F4") {
        e.preventDefault();
        if (step === "venda") discountRef.current?.focus();
        else setStep("venda");
      } else if (e.key === "F6") {
        e.preventDefault();
        if (step === "venda") goPayment();
      } else if (e.key === "F9") {
        e.preventDefault();
        if (step === "venda") goPayment();
        else if (!busy) void confirm();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, busy, goPayment, confirm]);

  if (step === "pagamento") {
    return (
      <div className="mx-auto h-full w-full max-w-lg space-y-4 overflow-y-auto">
        <button type="button" className="text-sm text-brass" onClick={() => setStep("venda")}>
          ← Voltar à venda
        </button>
        <div className="rounded-3xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-5 text-center shadow-[var(--card-shadow)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Total a receber</p>
          <p className="display tnum mt-2 text-5xl text-ink">{money(total)}</p>
          <p className="mt-1 text-sm text-muted">
            {qtd} {qtd === 1 ? "item" : "itens"}
            {discount > 0 ? ` · desconto ${money(discount)}` : ""}
          </p>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={openSale}
            onChange={(e) => setOpenSale(e.target.checked)}
          />
          Deixar em aberto / crediário ({profile.customerSingular.toLowerCase()} paga depois)
        </label>
        {openSale && (
          <Field label="Parcelas do crediário (1 = sem parcelar)">
            <select value={installments} onChange={(e) => setInstallments(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-sm outline-none">
              {[1,2,3,4,5,6,10,12].map((n) => <option key={n} value={n}>{n}x{total > 0 ? ` de ${(total/n).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}` : ""}</option>)}
            </select>
          </Field>
        )}

        {!openSale && (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Pagamento — pode dividir em mais de uma forma
            </p>
            <div className="space-y-2">
              {payRows.map((row, idx) => (
                <div key={idx} className="rounded-2xl border border-line bg-card/60 p-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Forma" className="min-w-36 flex-1">
                      <select
                        value={row.method}
                        onChange={(e) =>
                          setPayRows((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, method: e.target.value } : r))
                          )
                        }
                        className="h-10 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-sm outline-none focus:border-brass/60"
                      >
                        {PAY_BTNS.map((b) => (
                          <option
                            key={b.id}
                            value={b.id}
                            disabled={payRows.some((r, i) => i !== idx && r.method === b.id)}
                          >
                            {b.icon} {b.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Valor nesta forma (R$)" className="min-w-32 flex-1">
                      <Input
                        inputMode="decimal"
                        value={row.amount}
                        onChange={(e) =>
                          setPayRows((rows) =>
                            rows.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r))
                          )
                        }
                        placeholder="0,00"
                      />
                    </Field>
                    {payRows.length > 1 && (
                      <button
                        type="button"
                        className="h-10 px-2 text-xs text-danger hover:underline"
                        onClick={() => setPayRows((rows) => rows.filter((_, i) => i !== idx))}
                      >
                        remover
                      </button>
                    )}
                  </div>
                  {row.method === "DINHEIRO" && (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Field label="Dinheiro recebido (R$)" className="min-w-32 flex-1">
                        <Input
                          inputMode="decimal"
                          value={row.received}
                          onChange={(e) =>
                            setPayRows((rows) =>
                              rows.map((r, i) => (i === idx ? { ...r, received: e.target.value } : r))
                            )
                          }
                          placeholder="Ex.: 100,00"
                        />
                      </Field>
                      {change > 0 && (
                        <p className="pb-2 text-sm font-bold text-ok">Troco: {money(change)}</p>
                      )}
                    </div>
                  )}
                  {row.method === "PIX" && (
                    <p className="mt-2 break-all text-xs text-muted">
                      Chave PIX: <strong className="text-ink">{pixKey || "cadastre em Configurações"}</strong>
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={payRows.length >= PAY_BTNS.length}
                className="text-sm font-semibold text-brass hover:underline disabled:opacity-40"
                onClick={() => {
                  const used = new Set(payRows.map((r) => r.method));
                  const next = PAY_BTNS.find((b) => !used.has(b.id));
                  if (!next) return;
                  setPayRows((rows) => [
                    ...rows,
                    {
                      method: next.id,
                      amount: remaining > 0 ? remaining.toFixed(2).replace(".", ",") : "",
                      received: "",
                    },
                  ]);
                }}
              >
                + Dividir em outra forma
              </button>
              <p className={`tnum text-sm font-semibold ${Math.abs(remaining) <= 0.01 ? "text-ok" : "text-warn"}`}>
                {Math.abs(remaining) <= 0.01
                  ? "Total fechado ✓"
                  : remaining > 0
                    ? `Falta ${money(remaining)}`
                    : `Passou ${money(-remaining)}`}
              </p>
            </div>
          </>
        )}

        <Field label={`${profile.customerSingular} (obrigatório em aberto)`}>
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="h-10 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-sm outline-none transition hover:border-brass/35 focus:border-brass/60 focus:ring-4 focus:ring-brass/15"
          >
            <option value="">Consumidor (não identificado)</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="button"
          disabled={busy || (openSale && !customerId)}
          className="h-14 w-full rounded-2xl bg-gradient-to-br from-[#27a35c] to-[#177a41] text-base font-bold text-white shadow-[0_10px_26px_rgba(31,138,77,0.4),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50 disabled:shadow-none"
          onClick={() => void confirm()}
        >
          {busy ? "Registrando…" : openSale ? "Confirmar em aberto (F9)" : "Confirmar pagamento (F9)"}
        </button>
        <p className="text-center text-[11px] text-muted">{SHORTCUTS}</p>
        {msg && <p className="text-sm text-brass">{msg}</p>}
      </div>
    );
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
      <div className="min-w-0">
        <form className="relative mb-4" onSubmit={(e) => { e.preventDefault(); addCode(filter || code); setFilter(""); }}>
          <span className="pointer-events-none absolute left-[18px] top-1/2 -translate-y-1/2 text-xl">🔎</span>
          <input ref={searchRef} value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus
            placeholder={profile.features.imei ? "Buscar por nome, código ou IMEI…" : "Buscar por nome ou código…"}
            className="w-full rounded-2xl border border-line bg-black/30 py-[17px] pl-[52px] pr-16 text-[17px] outline-none transition focus:border-brass focus:ring-4 focus:ring-brass/20" />
          <kbd className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md border border-line border-b-2 bg-white/10 px-2 py-0.5 text-[11px] text-muted">F2</kbd>
        </form>
        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setCatFilter("")}
            className={`rounded-full border px-4 py-2 text-[13px] font-semibold transition ${!catFilter ? "border-brass/60 bg-brass/20 text-white" : "border-line bg-white/5 text-muted hover:text-ink"}`}>Todos</button>
          {categories.map((c) => (
            <button key={c} type="button" onClick={() => setCatFilter(catFilter === c ? "" : c)}
              className={`rounded-full border px-4 py-2 text-[13px] font-semibold transition ${catFilter === c ? "border-brass/60 bg-brass/20 text-white" : "border-line bg-white/5 text-muted hover:text-ink"}`}>
              {productIcon("", c)} {CATEGORY_LABELS[c] || c}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(178px,1fr))] gap-3">
          {catalog.map((p) => (
            <button key={p.id} type="button" onClick={() => addProduct(p)}
              className="rounded-[17px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4 text-left transition duration-150 hover:-translate-y-0.5 hover:border-brass/60 active:scale-[0.98]">
              <span className="mb-3 grid h-[52px] place-items-center rounded-xl bg-brass/15 text-[26px]">{productIcon(p.name, p.category)}</span>
              <b className="block min-h-9 text-sm leading-snug">{p.name}</b>
              <span className="tnum block truncate text-[11px] text-muted">{profile.features.imei && p.imei1 ? `IMEI …${p.imei1.slice(-4)}` : p.sku}
                {p.category === "APARELHO" && p.batteryHealth != null ? ` · bateria ${p.batteryHealth}%` : ""}</span>
              <span className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <b className="tnum whitespace-nowrap text-[15px] text-brass">{money(p.salePrice)}</b>
                <span className={`tnum whitespace-nowrap text-[11px] ${p.stock <= 6 ? "font-bold text-warn" : "text-muted"}`}>{p.stock} em estoque</span>
              </span>
            </button>
          ))}
          {catalog.length === 0 && <p className="col-span-full py-10 text-center text-sm text-muted">Nenhum produto encontrado.</p>}
        </div>
      </div>

      <aside className="rounded-[20px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-5 shadow-[var(--card-shadow)] lg:sticky lg:top-0">
        <h2 className="text-lg font-bold">Venda atual</h2>
        <div className="mb-3 mt-1 flex items-center gap-1.5 text-[13px] text-muted">
          <span>{profile.customerSingular}:</span>
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} aria-label={`${profile.customerSingular} da venda`}
            className="max-w-[220px] rounded-lg border border-transparent bg-transparent px-1 py-0.5 font-semibold text-ink outline-none transition hover:border-line focus:border-brass/60">
            <option value="">Consumidor final</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <span className="text-brass">· trocar</span>
        </div>
        {lines.length === 0 ? (
          <div className="py-8 text-center text-sm leading-relaxed text-muted">
            <span className="mb-2 block text-3xl">🛒</span>
            Conta vazia.<br />Toque num produto ou bipe o código de barras{profile.features.imei ? " / IMEI" : ""}.
          </div>
        ) : lines.map((l) => (
          <div key={l.id} className="flex items-center gap-2.5 border-b border-dashed border-white/10 py-3">
            <div className="min-w-0 flex-1">
              <b className="block truncate text-[13.5px] leading-snug">{l.name}</b>
              <span className="tnum text-[11.5px] text-muted">{money(l.salePrice)} un.{profile.features.imei && l.imei1 ? ` · IMEI ${l.imei1}` : ""}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" aria-label="Diminuir" className="h-7 w-7 rounded-lg border border-line bg-white/5 text-base transition hover:border-brass/50 active:scale-95"
                onClick={() => setCart((prev) => prev.map((i) => i.id === l.id ? { ...i, qty: i.qty - 1 } : i).filter((i) => i.qty > 0))}>−</button>
              <b className="tnum min-w-[18px] text-center text-sm">{l.qty}</b>
              <button type="button" aria-label="Aumentar" className="h-7 w-7 rounded-lg border border-line bg-white/5 text-base transition hover:border-brass/50 active:scale-95"
                onClick={() => addProduct(l)}>+</button>
            </div>
            <b className="tnum min-w-[74px] shrink-0 text-right text-sm">{money(l.total)}</b>
          </div>
        ))}
        <div className="mt-3.5 flex items-center gap-2.5">
          <label htmlFor="pdv-desconto" className="text-[13px] text-muted">Desconto <kbd className="rounded-md border border-line border-b-2 bg-white/10 px-1.5 py-0.5 text-[11px]">F4</kbd></label>
          <input id="pdv-desconto" ref={discountRef} inputMode="decimal" value={discountText}
            onChange={(e) => setDiscountText(e.target.value)} placeholder="0"
            className="w-[110px] rounded-xl border border-line bg-black/30 px-3 py-2 text-sm outline-none transition focus:border-brass focus:ring-4 focus:ring-brass/20" />
          <span className="text-[13px] text-muted">R$</span>
          {[5, 10].map((pct) => (
            <button key={pct} type="button" disabled={subtotal <= 0}
              className="rounded-lg border border-line bg-white/5 px-2 py-1.5 text-[11px] font-semibold transition hover:border-brass/50 disabled:opacity-40"
              onClick={() => setDiscountText(((subtotal * pct) / 100).toFixed(2).replace(".", ","))}>−{pct}%</button>
          ))}
        </div>
        <div className="mt-4 grid gap-2 text-sm">
          <div className="flex justify-between text-muted"><span>Subtotal</span><span className="tnum">{money(subtotal)}</span></div>
          <div className="flex justify-between text-muted"><span>Desconto</span><span className="tnum">− {money(discount)}</span></div>
          <div className="mt-1 flex justify-between border-t border-line pt-3 text-[21px] font-extrabold"><span>Total</span><span className="tnum">{money(total)}</span></div>
        </div>
        <div className="my-4 grid grid-cols-4 gap-2">
          {PAY_BTNS.map((b) => (
            <button key={b.id} type="button"
              onClick={() => setPayRows([{ method: b.id, amount: "", received: "" }])}
              className={`rounded-[13px] border px-1 py-3 text-center text-xs font-semibold transition ${payRows[0]?.method === b.id && !openSale ? "border-brass bg-brass/15 text-white" : "border-line bg-white/5 text-muted hover:text-ink"}`}>
              <span className="mb-1 block text-[19px]">{b.icon}</span>{b.label}
            </button>
          ))}
        </div>
        <button type="button" disabled={lines.length === 0} onClick={goPayment}
          className="w-full rounded-2xl bg-gradient-to-br from-[#3ecf7f] to-[#128a4c] py-4 text-[17px] font-bold text-white shadow-[0_12px_28px_rgba(47,191,113,0.35)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-40 disabled:shadow-none">
          Finalizar venda · {money(total)}
        </button>
        <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
          <span><kbd className="rounded-md border border-line border-b-2 bg-white/10 px-1.5 py-0.5">F2</kbd> buscar</span>
          <span><kbd className="rounded-md border border-line border-b-2 bg-white/10 px-1.5 py-0.5">F4</kbd> desconto</span>
          <span><kbd className="rounded-md border border-line border-b-2 bg-white/10 px-1.5 py-0.5">F6</kbd> pagamento</span>
          <span><kbd className="rounded-md border border-line border-b-2 bg-white/10 px-1.5 py-0.5">F9</kbd> finalizar</span>
        </div>
        {msg && <p className="mt-3 text-center text-xs text-brass">{msg}</p>}
      </aside>
    </div>
  );
}
