"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export const THEMES = [
  {
    id: "azul",
    name: "Azul",
    hint: "Escuro, padrão",
    paper: "#0a0f1c",
    card: "#151e33",
    line: "#22304d",
    accent: "#2b8fff",
    text: "#f2f5fb",
  },
  {
    id: "verde",
    name: "Verde",
    hint: "Escuro esverdeado",
    paper: "#0a120e",
    card: "#15261d",
    line: "#22402f",
    accent: "#2fbf71",
    text: "#f2f5fb",
  },
  {
    id: "roxo",
    name: "Roxo",
    hint: "Escuro arroxeado",
    paper: "#100b1e",
    card: "#1f1738",
    line: "#322457",
    accent: "#8b5cf6",
    text: "#f2f5fb",
  },
  {
    id: "ambar",
    name: "Âmbar",
    hint: "Escuro quente",
    paper: "#14100a",
    card: "#261d12",
    line: "#45351c",
    accent: "#f59e0b",
    text: "#f2f5fb",
  },
  {
    id: "claro",
    name: "Claro",
    hint: "Tema claro completo",
    paper: "#f4f6fb",
    card: "#ffffff",
    line: "#d7e0ef",
    accent: "#1f7ae0",
    text: "#16213a",
  },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  // Botões nativos da janela acompanham o tema (só no desktop).
  try {
    (window as { assistec?: { setTitleBarTheme?: (t: string) => void } }).assistec?.setTitleBarTheme?.(id);
  } catch {}
  try {
    localStorage.setItem("assistec-theme", id);
  } catch {
    // localStorage indisponível: o tema vale só nesta sessão.
  }
}

export function ThemePicker() {
  const [current, setCurrent] = useState<ThemeId>("azul");

  useEffect(() => {
    const saved = document.documentElement.dataset.theme as ThemeId | undefined;
    if (saved && THEMES.some((t) => t.id === saved)) setCurrent(saved);
  }, []);

  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Tema do sistema
      </p>
      <p className="mt-1 text-sm text-muted">
        A cor vale para este computador e fica salva para as próximas aberturas.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {THEMES.map((t) => {
          const active = current === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                applyTheme(t.id);
                setCurrent(t.id);
              }}
              aria-pressed={active}
              className={cn(
                "group rounded-2xl border p-2.5 text-left transition duration-150 active:scale-[0.98]",
                active
                  ? "border-brass ring-4 ring-brass/20"
                  : "border-line hover:border-brass/40"
              )}
            >
              <span
                className="relative block h-16 overflow-hidden rounded-xl border"
                style={{ background: t.paper, borderColor: t.line }}
              >
                <span
                  className="absolute left-2 top-2 h-2 w-10 rounded-full"
                  style={{ background: t.text, opacity: 0.85 }}
                />
                <span
                  className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5 rounded-lg border px-2 py-1.5"
                  style={{ background: t.card, borderColor: t.line }}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: t.accent }}
                  />
                  <span
                    className="h-1.5 flex-1 rounded-full"
                    style={{ background: t.text, opacity: 0.35 }}
                  />
                </span>
                {active && (
                  <span
                    className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-white"
                    style={{ background: t.accent }}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className="mt-2 block text-sm font-semibold text-ink">{t.name}</span>
              <span className="block text-xs text-muted">{t.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
