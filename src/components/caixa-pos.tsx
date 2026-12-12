"use client";

import { cashMovement, checkoutSale, closeCash } from "@/lib/actions/cash";
import { Button, Field, Input } from "@/components/ui";
import { money } from "@/lib/format";
import { useMemo, useRef, useState } from "react";
import { ShoppingCart } from "lucide-react";

type Prod = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  salePrice: number;
  stock: number;
};

const PAY_BTNS = [
  { id: "DINHEIRO", label: "Dinheiro" },
  { id: "PIX", label: "PIX" },
  { id: "CREDITO", label: "Crédito" },
  { id: "DEBITO", label: "Débito" },
  { id: "EM_ABERTO", label: "Em aberto" },
] as const;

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
  const [method, setMethod] = useState("PIX");
  const [customerId, setCustomerId] = useState("");
  const [discount, setDiscount] = useState(0);
  const [busy, setBusy] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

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
  const total = Math.max(0, subtotal - discount);
  const qtd = lines.reduce((s, l) => s + l.qty, 0);
  const catalog = products.filter((p) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode || "").includes(q)
    );
  });

  function addProduct(p: Prod) {
    if (p.stock <= 0) {
      setMsg(`${p.name} sem estoque.`);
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
    const p = products.find(
      (x) =>
        x.barcode === q ||
        x.sku.toLowerCase() === q.toLowerCase() ||
        x.name.toLowerCase() === q.toLowerCase()
    );
    if (!p) {
      setMsg("Produto não encontrado.");
      return;
    }
    addProduct(p);
    setCode("");
    scanRef.current?.focus();
  }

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
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Forma de pagamento</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PAY_BTNS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setMethod(b.id)}
              className={`h-16 rounded-2xl border text-sm font-semibold transition active:scale-[0.98] ${
                method === b.id ? "border-brass bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_22px_var(--glow)]" : "border-line bg-card/70 text-ink hover:border-brass/40"
              }`}
            >
              {b.label}
            </button>
          ))}
          <button
            type="button"
            disabled
            className="h-16 rounded-2xl border border-dashed border-line text-xs text-muted"
          >
            Online (em breve)
          </button>
        </div>
        {method === "PIX" && (
          <div className="rounded-2xl border border-brass/40 bg-brass/10 p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Chave PIX</p>
            <p className="mt-1 break-all font-semibold">{pixKey || "Cadastre em Configurações"}</p>
          </div>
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
          disabled={busy || (method === "EM_ABERTO" && !customerId)}
          className="h-14 w-full rounded-2xl bg-gradient-to-br from-[#27a35c] to-[#177a41] text-base font-bold text-white shadow-[0_10px_26px_rgba(31,138,77,0.4),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50 disabled:shadow-none"
          onClick={async () => {
            if (method === "EM_ABERTO" && !customerId) {
              setMsg("Selecione o cliente para deixar em aberto.");
              return;
            }
            setBusy(true);
            try {
              const fd = new FormData();
              fd.set("paymentMethod", method);
              fd.set("discount", String(discount));
              fd.set(
                "itemsJson",
                JSON.stringify(cart.map((item) => ({ productId: item.id, qty: item.qty })))
              );
              if (customerId) fd.set("customerId", customerId);
              const result = await checkoutSale(fd);
              if (!result.ok) {
                setMsg(result.error);
                return;
              }
              setCart([]);
              setDiscount(0);
              setCustomerId("");
              setStep("venda");
              setMsg("Venda registrada.");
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
          }}
        >
          {busy ? "Registrando…" : method === "EM_ABERTO" ? "Confirmar em aberto" : "Confirmar pagamento"}
        </button>
        {msg && <p className="text-sm text-brass">{msg}</p>}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 lg:flex-row">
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
            placeholder="Bipar código de barras ou SKU"
            autoFocus
          />
        </form>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          {lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 py-10 text-center"><span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-paper-2 text-xl text-muted"><ShoppingCart size={22} strokeWidth={1.6} /></span><p className="text-sm font-medium text-ink">Conta vazia</p><p className="mt-1 text-xs leading-relaxed text-muted">Toque num produto ou bipe o código de barras.</p></div>
          ) : (
            <ul className="divide-y divide-line/60">
              {lines.map((l) => (
                <li key={l.id} className="-mx-2 flex items-center justify-between gap-2 rounded-xl px-2 py-2.5 transition hover:bg-[var(--hover)]">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="tnum text-xs text-muted">
                      {l.qty} × {money(l.salePrice)}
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
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Buscar produto…"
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
              <p className="tnum mt-1 text-[10px] text-muted">est. {p.stock}</p>
              <p className="tnum mt-1 text-sm font-bold text-brass">{money(p.salePrice)}</p>
            </button>
          ))}
        </div>
        <div className="-mx-1 mt-3 rounded-2xl border border-line/80 bg-paper-2/70 px-3 pb-3 pt-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="flex items-end justify-between">
            <span className="text-xs text-muted">{qtd} itens</span>
            <span className="display tnum text-[32px] leading-none">{money(total)}</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              className="h-12 rounded-xl border border-line bg-card/60 text-xs font-semibold transition hover:border-brass/40 active:scale-[0.98]"
              onClick={() => setCart([])}
            >
              Limpar
            </button>
            <button
              type="button"
              className="h-12 rounded-xl border border-line bg-card/60 text-xs font-semibold transition hover:border-brass/40 active:scale-[0.98]"
              onClick={() => {
                const v = Number(prompt("Desconto em R$", String(discount)) || discount);
                if (Number.isFinite(v) && v >= 0) setDiscount(v);
              }}
            >
              Desconto
            </button>
            <button
              type="button"
              disabled={lines.length === 0}
              className="h-12 rounded-xl bg-gradient-to-br from-[#27a35c] to-[#177a41] text-sm font-bold text-white shadow-[0_8px_22px_rgba(31,138,77,0.4),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 disabled:shadow-none"
              onClick={() => setStep("pagamento")}
            >
              Pagar
            </button>
          </div>
          {msg && <p className="mt-2 text-xs text-brass">{msg}</p>}
        </div>
      </section>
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
