"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle2, Download, RefreshCw, Sparkles, WifiOff } from "lucide-react";
import { Button } from "@/components/ui";

// Tela de atualização do programa (só desktop/Electron): modal com a cara
// do Assistec no lugar do dialog nativo do Windows. O processo principal
// (desktop/main.js) manda os eventos pelo preload já com as melhorias
// limpas — sem download Windows/Linux, planos, preços ou links da vitrine
// da release. Na versão web window.assistec não existe e nada aparece.

export type UpdateEvent = {
  type: "available" | "progress" | "downloaded" | "not-available" | "error" | "dismiss";
  version?: string;
  items?: string[];
  percent?: number;
  kind?: "check" | "download";
};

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

type ModalState =
  | { phase: "available"; version: string; items: string[] }
  | { phase: "downloading"; version: string; percent: number }
  | { phase: "downloaded"; version: string }
  | { phase: "notice"; title: string; message: string };

export function UpdateModal() {
  const [state, setState] = useState<ModalState | null>(null);

  useEffect(() => {
    const api = typeof window !== "undefined" ? window.assistec : undefined;
    if (!api?.isDesktop || !api.onUpdateEvent) return;
    const unsubscribe = api.onUpdateEvent((event) => {
      // Confirma o recebimento: sem o ack em 4s o main usa o dialog
      // nativo como reserva, para a atualização nunca ficar travada.
      api.ackUpdateEvent?.();
      switch (event.type) {
        case "available":
          setState({
            phase: "available",
            version: event.version || "",
            items: event.items?.length ? event.items : ["Melhorias e correções nesta versão."],
          });
          break;
        case "progress":
          setState((prev) =>
            prev?.phase === "downloaded"
              ? prev
              : { phase: "downloading", version: event.version || "", percent: event.percent || 0 }
          );
          break;
        case "downloaded":
          setState({ phase: "downloaded", version: event.version || "" });
          break;
        case "not-available":
          setState({
            phase: "notice",
            title: "Você já está na versão mais recente",
            message: event.version
              ? `O Assistec System ${event.version} é a versão mais nova. Nada para atualizar por aqui.`
              : "Nada para atualizar por aqui.",
          });
          break;
        case "error":
          setState({
            phase: "notice",
            title:
              event.kind === "download"
                ? "Não foi possível baixar a atualização"
                : "Não foi possível verificar agora",
            message: "Confira a conexão com a internet e tente de novo em Configurações.",
          });
          break;
        case "dismiss":
          setState(null);
          break;
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setState(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state?.phase]);

  if (!state) return null;

  const close = () => setState(null);

  async function onDownload() {
    if (state?.phase !== "available") return;
    setState({ phase: "downloading", version: state.version, percent: 0 });
    try {
      await window.assistec?.downloadUpdate?.();
    } catch {
      setState({
        phase: "notice",
        title: "Não foi possível baixar a atualização",
        message: "Confira a conexão com a internet e tente de novo em Configurações.",
      });
    }
  }

  async function onInstall() {
    try {
      await window.assistec?.installUpdate?.();
    } catch {
      /* o main cuida do reinício; se falhar, o aviso volta na próxima abertura */
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Atualização do Assistec System"
        className="w-full max-w-lg rounded-3xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-6 shadow-[var(--card-shadow)] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        {state.phase === "available" && (
          <>
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow)]">
                <Sparkles className="h-6 w-6" />
              </span>
              <div>
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
                  <span className="h-1.5 w-1.5 rounded-full bg-brass shadow-[0_0_10px_var(--glow)]" />
                  Atualização disponível
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
                  Nova versão {state.version}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Saiu uma versão nova do Assistec System. Veja o que melhora para a sua loja:
                </p>
              </div>
            </div>

            <ul className="mt-5 max-h-[42vh] space-y-2.5 overflow-y-auto pr-1">
              {state.items.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-3 rounded-xl border border-line/60 bg-paper-2/60 px-3.5 py-2.5 text-sm leading-relaxed text-ink"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brass/15 text-brass">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>

            <p className="mt-4 text-xs leading-relaxed text-muted">
              O programa baixa a atualização e instala ao reiniciar. Seus dados ficam como estão.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <Button type="button" variant="outline" onClick={close}>
                Depois
              </Button>
              <Button type="button" autoFocus onClick={onDownload}>
                <Download className="h-4 w-4" />
                Atualizar agora
              </Button>
            </div>
          </>
        )}

        {state.phase === "downloading" && (
          <>
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow)]">
                <Download className="h-6 w-6 animate-bounce" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
                  Baixando atualização
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
                  Versão {state.version} — {state.percent}%
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Pode continuar usando o programa. Quando terminar, avisamos para reiniciar e
                  instalar.
                </p>
              </div>
            </div>
            <div className="mt-6 h-2.5 overflow-hidden rounded-full bg-paper-2">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[var(--brass-soft)] to-brass-2 transition-[width] duration-300"
                style={{ width: `${state.percent}%` }}
              />
            </div>
            <div className="mt-5 flex justify-end">
              <Button type="button" variant="outline" onClick={close}>
                Fechar e continuar usando
              </Button>
            </div>
          </>
        )}

        {state.phase === "downloaded" && (
          <>
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow)]">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
                  Atualização pronta
                </p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
                  Versão {state.version} baixada
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Reinicie o programa para concluir a instalação. Leva só alguns segundos e seus
                  dados ficam como estão.
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <Button type="button" variant="outline" onClick={close}>
                Depois
              </Button>
              <Button type="button" autoFocus onClick={onInstall}>
                <RefreshCw className="h-4 w-4" />
                Reiniciar e instalar
              </Button>
            </div>
          </>
        )}

        {state.phase === "notice" && (
          <>
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-line bg-paper-2/80 text-brass">
                {state.title.includes("mais recente") ? (
                  <CheckCircle2 className="h-6 w-6" />
                ) : (
                  <WifiOff className="h-6 w-6" />
                )}
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
                  Atualizações
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-ink">{state.title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">{state.message}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <Button type="button" autoFocus onClick={close}>
                Entendi
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
