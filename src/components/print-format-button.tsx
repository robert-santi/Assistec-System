"use client";

// Imprimir em A4, 80mm ou 58mm (térmica de cupom) — pedido do Robert,
// 2026-12-20. A última escolha fica guardada neste computador e vale para
// OS, orçamento e nota.
import { useEffect, useState } from "react";

const STORAGE_KEY = "assistec-print-format";
type Format = "a4" | "80" | "58";

export function PrintFormatButton({
  href,
  label = "Imprimir",
}: {
  href: string;
  label?: string;
}) {
  const [format, setFormat] = useState<Format>("a4");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "80" || saved === "58" || saved === "a4") setFormat(saved);
    } catch {
      /* sem localStorage: fica A4 */
    }
  }, []);

  const choose = (value: Format) => {
    setFormat(value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      /* vale só nesta sessão */
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <select
        aria-label="Formato de impressão"
        title="Formato: folha A4 ou cupom térmico 80/58mm"
        value={format}
        onChange={(e) => choose(e.target.value as Format)}
        className="h-10 rounded-xl border border-line bg-card px-2 text-sm text-ink"
      >
        <option value="a4">A4</option>
        <option value="80">80mm</option>
        <option value="58">58mm</option>
      </select>
      <a
        href={`${href}?format=${format}`}
        className="inline-flex h-10 items-center rounded-xl bg-ink px-4 text-sm font-medium text-ink-2"
      >
        {label}
      </a>
    </span>
  );
}

// "Salvar e imprimir" do assistente Simples: a OS abre e a impressão
// (PDF no formato escolhido) abre junto, uma vez só.
export function AutoPrint({ href }: { href: string }) {
  useEffect(() => {
    const t = setTimeout(() => window.open(href, "_blank"), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <p className="mb-4 rounded-xl border border-brass/40 bg-brass/10 px-4 py-3 text-sm">
      OS criada. A impressão deve abrir em outra janela — se o navegador
      segurar,{" "}
      <a href={href} target="_blank" rel="noreferrer" className="font-bold underline">
        clique aqui para imprimir
      </a>
      .
    </p>
  );
}
