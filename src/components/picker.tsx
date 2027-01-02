"use client";

// Seleção em cartões buscáveis (cliente, equipamento/pet, item…):
// mesmo valor enviado do <select> antigo (input hidden com o name),
// visual de cartão do PDV/Caixa. "+ Novo" continua sendo uma opção.
import { useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type PickerOption = { id: string; title: string; subtitle?: string; icon?: string };

export function Picker({
  name,
  value,
  onChange,
  options,
  newLabel,
  searchPlaceholder,
  emptyText = "Nada encontrado.",
}: {
  name: string;
  value: string;
  onChange: (id: string) => void;
  options: PickerOption[];
  newLabel?: string;
  searchPlaceholder: string;
  emptyText?: string;
}) {
  const [q, setQ] = useState("");
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle
      ? options.filter((o) => `${o.title} ${o.subtitle || ""}`.toLowerCase().includes(needle))
      : options;
    return list.slice(0, 30);
  }, [options, q]);
  const selected = options.find((o) => o.id === value);
  return (
    <div className="overflow-hidden rounded-[18px] border border-line bg-paper-2/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <input type="hidden" name={name} value={value} />
      <label className="flex items-center gap-2.5 border-b border-line/70 px-3.5">
        <Search size={16} className="shrink-0 text-muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={searchPlaceholder}
          className="h-11 w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted/60"
        />
        {selected && (
          <span className="hidden shrink-0 items-center gap-1 rounded-full bg-brass/15 px-2.5 py-1 text-[11px] font-bold text-brass sm:inline-flex">
            <Check size={12} /> {selected.title}
          </span>
        )}
      </label>
      <div className="max-h-56 space-y-1.5 overflow-y-auto overscroll-contain p-2">
        {newLabel && (
          <button
            type="button"
            onClick={() => onChange("__new__")}
            className={cn(
              "flex w-full items-center gap-3 rounded-[14px] border border-dashed px-3.5 py-3 text-left text-sm font-semibold transition",
              value === "__new__"
                ? "border-brass/70 bg-brass/12 text-ink ring-4 ring-brass/10"
                : "border-line text-muted hover:border-brass/40 hover:text-ink"
            )}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brass/15 text-brass">
              <Plus size={17} />
            </span>
            {newLabel}
          </button>
        )}
        {visible.map((o) => {
          const active = value === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => onChange(o.id)}
              className={cn(
                "flex w-full items-center gap-3 rounded-[14px] border px-3.5 py-3 text-left transition",
                active
                  ? "border-brass/70 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] shadow-[0_8px_24px_var(--glow)] ring-4 ring-brass/10"
                  : "border-transparent hover:border-line hover:bg-[var(--hover)]"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
                  active ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white" : "bg-paper-2 text-muted"
                )}
              >
                {o.icon || o.title.trim().charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{o.title}</span>
                {o.subtitle && <span className="block truncate text-xs text-muted">{o.subtitle}</span>}
              </span>
              {active && <Check size={17} className="shrink-0 text-brass" />}
            </button>
          );
        })}
        {visible.length === 0 && (
          <p className="px-3 py-5 text-center text-sm text-muted">{emptyText}</p>
        )}
      </div>
    </div>
  );
}
