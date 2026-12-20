"use client";

// Botão "Lançar manualmente" do Estoque: abre um modal para lançar
// entrada, saída ou ajuste (para mais / para menos) sem ocupar a tela
// inteira com o formulário de movimentação (pedido do Robert, 2026-12-20).
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input } from "./ui";
import { moveStockAction } from "@/lib/actions/inventory";
import { STOCK_MOVE_TYPES, type StockMoveType } from "@/lib/constants";

export type StockMoveProduct = {
  id: string;
  name: string;
  sku: string;
  stock: number;
  active: boolean;
};

type State = { ok?: boolean; error?: string; message?: string };

export function StockMoveButton({
  products,
  initialProductId,
  variant = "primary",
  label = "Lançar manualmente",
}: {
  products: StockMoveProduct[];
  initialProductId?: string;
  variant?: "primary" | "outline" | "ghost";
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <StockMoveModal
          products={products}
          initialProductId={initialProductId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function StockMoveModal({
  products,
  initialProductId,
  onClose,
}: {
  products: StockMoveProduct[];
  initialProductId?: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState<State, FormData>(moveStockAction, {});
  const [query, setQuery] = useState("");
  const [productId, setProductId] = useState(initialProductId || "");
  const [type, setType] = useState<StockMoveType>("ENTRADA");
  const [qty, setQty] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (state.ok) {
      const t = setTimeout(onClose, 900);
      return () => clearTimeout(t);
    }
  }, [state.ok, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = products.filter((p) => p.active);
    if (!q) return base.slice(0, 30);
    return base
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [products, query]);

  const selected = products.find((p) => p.id === productId);
  const qtyNum = Number(qty.replace(",", ".")) || 0;
  const result =
    selected && qtyNum > 0
      ? selected.stock + STOCK_MOVE_TYPES[type].sign * qtyNum
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Lançar movimento de estoque manualmente"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-line bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-5 shadow-[var(--card-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
              Estoque
            </p>
            <h2 className="display text-xl text-ink">Lançar manualmente</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg px-2 py-1 text-lg leading-none text-muted transition hover:bg-[var(--hover)] hover:text-ink"
          >
            ×
          </button>
        </div>

        <form action={action} className="space-y-4">
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="type" value={type} />

          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              Produto
            </span>
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome ou SKU…"
              autoComplete="off"
            />
            <ul className="mt-2 max-h-44 divide-y divide-line/50 overflow-y-auto rounded-xl border border-line/70 bg-paper-2/60">
              {filtered.length === 0 && (
                <li className="px-3 py-3 text-sm text-muted">
                  Nenhum produto encontrado.
                </li>
              )}
              {filtered.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setProductId(p.id)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-[var(--hover)] ${
                      p.id === productId ? "bg-brass/10 text-ink" : "text-muted"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block font-mono text-[11px]">{p.sku}</span>
                    </span>
                    <span className="shrink-0 text-xs">
                      estoque <span className="font-semibold text-ink">{p.stock}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              Tipo de movimento
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(STOCK_MOVE_TYPES) as StockMoveType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`h-10 rounded-xl border text-sm font-medium transition ${
                    type === t
                      ? "border-brass/60 bg-brass/15 text-ink ring-4 ring-brass/15"
                      : "border-line bg-paper-2/80 text-muted hover:border-brass/35 hover:text-ink"
                  }`}
                >
                  {STOCK_MOVE_TYPES[t].label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                Quantidade
              </span>
              <Input
                name="qty"
                type="number"
                step="0.01"
                min="0"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="0"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                Motivo
              </span>
              <Input name="reason" placeholder="Compra, avaria, contagem…" autoComplete="off" />
            </label>
          </div>

          {selected && (
            <p className="rounded-xl border border-line/70 bg-paper-2/60 px-3 py-2 text-sm text-muted">
              {selected.name}: estoque atual{" "}
              <span className="font-semibold text-ink">{selected.stock}</span>
              {result !== null && (
                <>
                  {" → "}
                  <span
                    className={`font-semibold ${result < 0 ? "text-danger" : "text-ok"}`}
                  >
                    {result}
                  </span>
                  {result < 0 && " (não pode ficar negativo)"}
                </>
              )}
            </p>
          )}

          {state.error && <p className="text-sm text-danger">{state.error}</p>}
          {state.message && <p className="text-sm text-ok">{state.message}</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={pending || !productId || qtyNum <= 0 || (result !== null && result < 0)}
            >
              {pending ? "Lançando..." : "Lançar movimento"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
