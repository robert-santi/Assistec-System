"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff } from "lucide-react";
import { setHideValues } from "@/lib/actions/ui-mode";

// Botão ocultar/mostrar valores: grava a preferência no banco
// (User.hideValues) e atualiza a tela na hora.
export function HideValuesToggle({ initial }: { initial: boolean }) {
  const [hidden, setHidden] = useState(initial);
  const [, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={hidden}
      onClick={() => {
        const next = !hidden;
        setHidden(next);
        startTransition(async () => {
          await setHideValues(next);
        });
      }}
      className="inline-flex h-9 items-center gap-2 rounded-xl border border-line bg-card/70 px-3 text-xs font-semibold text-ink transition hover:border-brass/40 active:scale-[0.98]"
    >
      {hidden ? <Eye size={15} /> : <EyeOff size={15} />}
      {hidden ? "Mostrar valores" : "Ocultar valores"}
    </button>
  );
}
