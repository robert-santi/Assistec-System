"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import type { UpdateEvent } from "@/components/update-modal";

declare global {
  interface Window {
    assistec?: {
      isDesktop: boolean;
      checkForUpdates: () => Promise<{ ok: boolean; reason?: string }>;
      getVersion: () => Promise<string>;
      restartForRestore?: () => Promise<unknown>;
      setTitleBarTheme?: (themeId: string) => void;
      onUpdateEvent?: (callback: (event: UpdateEvent) => void) => () => void;
      ackUpdateEvent?: () => void;
      downloadUpdate?: () => Promise<unknown>;
      installUpdate?: () => Promise<unknown>;
    };
  }
}

// Botão "Verificar atualizações" — só aparece na versão desktop (Electron).
// Na versão web window.assistec não existe e o cartão nem é renderizado.
export function UpdateCheck() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.assistec?.isDesktop) {
      setIsDesktop(true);
      window.assistec.getVersion().then(setVersion).catch(() => {});
    }
  }, []);

  if (!isDesktop) return null;

  async function onCheck() {
    if (!window.assistec) return;
    setBusy(true);
    setStatus("Verificando…");
    try {
      const res = await window.assistec.checkForUpdates();
      if (!res.ok && res.reason === "feed-nao-configurado") {
        setStatus("Verificação ainda não configurada (falta apontar o repositório de releases).");
      } else if (!res.ok) {
        setStatus("Não foi possível verificar agora. Tente novamente.");
      } else {
        setStatus("Verificação feita — o resultado aparece aqui no programa.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="text-sm font-semibold">Atualizações do programa</p>
      <p className="mt-1 text-sm text-muted">
        Versão instalada: {version || "—"}. Ao abrir, o programa verifica sozinho se há versão nova e
        pergunta antes de baixar qualquer coisa.
      </p>
      <div className="mt-3 flex items-center gap-3">
        <Button type="button" onClick={onCheck} disabled={busy}>
          {busy ? "Verificando…" : "Verificar atualizações"}
        </Button>
        {status && <span className="text-xs text-muted">{status}</span>}
      </div>
    </div>
  );
}
