"use client";

// PDV do caixa: busca por nome/código/SKU/IMEI, desconto em campo
// próprio (sem prompt), pagamento múltiplo com troco só no dinheiro e
// atalhos de teclado documentados na tela:
// F2 busca · F4 desconto · F6 pagamento · F9 finalizar.
import { cashMovement, checkoutSale, closeCash } from "@/lib/actions/cash";
import { Button, Field, Input } from "@/components/ui";
import { money } from "@/lib/format";
import { parseBrNumber } from "@/lib/spreadsheet";
import { DEVICE_CONDITIONS } from "@/lib/constants";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShoppingCart } from "lucide-react";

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
  { id: "DINHEIRO", label: "Dinheiro" },
  { id: "PIX", label: "PIX" },
  { id: "CREDITO", label: "Crédito" },
  { id: "DEBITO", label: "Débito" },
] as const;

type PayRow = { method: string; amount: string; received: string };

const SHORTCUTS = "Atalhos: F2 buscar · F4 desconto · F6 pagamento · F9 finalizar";

export function CaixaPos({
  products,
  customers,
  pixKey,
}: {
  products: Prod[];
  customers: { id: string; name: string }[];
  pixKey: string;
}) {
  const [cart, setCart] = useState<{ id: string; qty: number }[]>([]);
  const [code, setCode] = useState("");
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState("");
  const [step, setStep] = useState<"venda" | "pagamento">("venda");
  const [customerId, setCustomerId] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [openSale, setOpenSale] = useState(false);
  const [payRows, setPayRows] = useState<PayRow[]>([
    { method: "PIX", amount: "", received: "" },
  ]);
  const [busy, setBusy] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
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
  const catalog = products.filter((p) => {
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
      setMsg("Produto não encontrado (nome, código, SKU ou IMEI).");
      return;
    }
    addProduct(p);
    setCode("");
    scanRef.current?.focus();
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
      setMsg("Selecione o cliente para deixar em aberto.");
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
      scanRef.current?.focus();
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
  }, [openSale, customerId, remaining, payRows, discount, cart, change]);

  // Atalhos do PDV. F2/F4/F6/F9 não conflitam com o Electron nem com
  // o navegador; preventDefault impede a ação padrão da tecla.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F2") {
        e.preventDefault();
        if (step === "venda") (searchRef.current || scanRef.current)?.focus();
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
          Deixar em aberto (cliente paga depois)
        </label>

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
                            {b.label}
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

        <Field label="Cliente (obrigatório em aberto)">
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
    <div className="flex h-full flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
      <section className="flex min-h-[280px] flex-1 flex-col rounded-3xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-3 shadow-[var(--card-shadow)] sm:p-4 lg:min-h-0">
        <form
          className="mb-3"
          onSubmit={(e) => {
            e.preventDefault();
            addCode(code);
          }}
        >
          <Input
            ref={scanRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Bipar código de barras, SKU ou IMEI e Enter"
            autoFocus
          />
        </form>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          {lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 py-10 text-center"><span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-paper-2 text-xl text-muted"><ShoppingCart size={22} strokeWidth={1.6} /></span><p className="text-sm font-medium text-ink">Conta vazia</p><p className="mt-1 text-xs leading-relaxed text-muted">Toque num produto ou bipe o código de barras / IMEI.</p></div>
          ) : (
            <ul className="divide-y divide-line/60">
              {lines.map((l) => (
                <li key={l.id} className="-mx-2 flex items-center justify-between gap-2 rounded-xl px-2 py-2.5 transition hover:bg-[var(--hover)]">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="tnum text-xs text-muted">
                      {l.qty} × {money(l.salePrice)}
                      {l.imei1 ? ` · IMEI ${l.imei1}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      className="h-9 w-9 rounded-xl border border-line bg-paper-2/60 text-lg transition hover:border-brass/40 active:scale-95"
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((i) => (i.id === l.id ? { ...i, qty: i.qty - 1 } : i))
                            .filter((i) => i.qty > 0)
                        )
                      }
                    >
                      −
                    </button>
                    <span className="tnum w-6 text-center text-sm font-semibold">{l.qty}</span>
                    <button
                      type="button"
                      className="h-9 w-9 rounded-xl border border-line bg-paper-2/60 text-lg transition hover:border-brass/40 active:scale-95"
                      onClick={() => addProduct(l)}
                    >
                      +
                    </button>
                    <span className="tnum w-[4.5rem] text-right text-sm font-bold">{money(l.total)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="flex min-h-[320px] flex-1 flex-col rounded-3xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-3 shadow-[var(--card-shadow)] sm:p-4 lg:min-h-0 lg:max-w-[46%]">
        <Input
          ref={searchRef}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Buscar por nome, SKU, código ou IMEI… (F2)"
          className="mb-3"
        />
        <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto sm:grid-cols-3">
          {catalog.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => addProduct(p)}
              className="rounded-2xl border border-line bg-paper-2/70 p-2.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition duration-150 hover:-translate-y-px hover:border-brass/50 hover:bg-[var(--hover)] active:scale-[0.98]"
            >
              <p className="line-clamp-2 text-xs font-semibold leading-tight">{p.name}</p>
              <p className="tnum mt-1 text-[10px] text-muted">
                est. {p.stock}
                {p.category === "APARELHO"
                  ? ` · ${DEVICE_CONDITIONS[p.deviceCondition as keyof typeof DEVICE_CONDITIONS] || "aparelho"}${p.batteryHealth != null ? ` · bateria ${p.batteryHealth}%` : ""}`
                  : ""}
              </p>
              {p.imei1 && <p className="tnum mt-0.5 truncate text-[10px] text-muted">IMEI {p.imei1}</p>}
              <p className="tnum mt-1 text-sm font-bold text-brass">{money(p.salePrice)}</p>
            </button>
          ))}
        </div>
        <div className="-mx-1 mt-3 rounded-2xl border border-line/80 bg-paper-2/70 px-3 pb-3 pt-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-end justify-between">
            <span className="text-xs text-muted">
              {qtd} itens{subtotal > 0 ? ` · subtotal ${money(subtotal)}` : ""}
            </span>
            <span className="display tnum text-[32px] leading-none">{money(total)}</span>
          </div>
          <div className="mt-3 flex items-end gap-2">
            <Field label="Desconto (R$) — F4" className="flex-1">
              <Input
                ref={discountRef}
                inputMode="decimal"
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
                placeholder="0,00"
              />
            </Field>
            {[5, 10].map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={subtotal <= 0}
                className="h-10 rounded-xl border border-line bg-card/60 px-3 text-xs font-semibold transition hover:border-brass/40 active:scale-[0.98] disabled:opacity-40"
                onClick={() =>
                  setDiscountText(((subtotal * pct) / 100).toFixed(2).replace(".", ","))
                }
              >
                −{pct}%
              </button>
            ))}
          </div>
          {discount > 0 && (
            <p className="mt-1 text-xs text-muted">Desconto aplicado: {money(discount)}</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="h-12 rounded-xl border border-line bg-card/60 text-xs font-semibold transition hover:border-brass/40 active:scale-[0.98]"
              onClick={() => {
                setCart([]);
                setDiscountText("");
              }}
            >
              Limpar
            </button>
            <button
              type="button"
              disabled={lines.length === 0}
              className="h-12 rounded-xl bg-gradient-to-br from-[#27a35c] to-[#177a41] text-sm font-bold text-white shadow-[0_8px_22px_rgba(31,138,77,0.4),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:shadow-none"
              onClick={goPayment}
            >
              Pagar (F6)
            </button>
          </div>
          {msg && <p className="mt-2 text-xs text-brass">{msg}</p>}
        </div>
      </section>
      </div>
      <p className="shrink-0 text-center text-[11px] text-muted">{SHORTCUTS}</p>
    </div>
  );
}

export function CaixaExtras({ cashExpected }: { cashExpected: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <form action={cashMovement} className="flex flex-wrap gap-2 rounded-2xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-3 shadow-[var(--card-shadow)]">
        <select name="type" className="h-10 rounded-xl border border-line bg-paper-2/80 px-2 text-sm outline-none transition hover:border-brass/35 focus:border-brass/60 focus:ring-4 focus:ring-brass/15">
          <option value="SANGRIA">Sangria</option>
          <option value="SUPRIMENTO">Suprimento</option>
        </select>
        <Input name="amount" type="number" step="0.01" placeholder="Valor" className="max-w-28" required />
        <Button type="submit" size="sm" variant="outline">
          Lançar
        </Button>
      </form>
      <form action={closeCash} className="flex flex-wrap items-end gap-2 rounded-2xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-3 shadow-[var(--card-shadow)]">
        <Field label="Dinheiro na gaveta" className="min-w-32 flex-1">
          <Input key={cashExpected.toFixed(2)} name="countedAmount" type="number" step="0.01" required defaultValue={cashExpected.toFixed(2)} />
        </Field>
        <Button type="submit" size="sm" variant="secondary">
          Fechar caixa
        </Button>
      </form>
    </div>
  );
}
