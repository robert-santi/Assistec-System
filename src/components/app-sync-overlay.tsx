"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CloudDownload, X, XCircle } from "lucide-react";

// Tela de sincronização com a nuvem ao abrir o programa: aplica os
// pedidos feitos pelo App Assistec System (celular) que estavam
// aguardando o PC da loja.
//
// Regra de ouro: NÃO piscar a cada abertura. A verificação inicial é
// silenciosa (fase "checking" não mostra nada); a tela só aparece se
// houver fila de verdade, mostra o progresso item a item, o resumo
// final (aplicados/recusados com motivo) e some sozinha.
//
// Com o programa ABERTO (correção 01/01/2027): este componente continua
// vigiando a fila — consulta o estado local a cada 8s, dispara a
// puxada ao focar a janela e, quando uma rodada nova termina com
// pedidos, atualiza a tela atual (router.refresh) e mostra um aviso
// discreto no canto. Antes, o aplicado pelo periódico só aparecia ao
// navegar ou reabrir o programa.

type Detail = { label: string; status: string; reason?: string };
type SyncState = {
  runId: number;
  phase: "idle" | "checking" | "applying" | "done" | "error";
  total: number;
  applied: number;
  rejected: number;
  currentLabel: string;
  finishedAt: string | null;
  message: string;
  details: Detail[];
};

export function AppSyncOverlay() {
  const router = useRouter();
  const [state, setState] = useState<SyncState | null>(null);
  const [visible, setVisible] = useState(false);
  const [toast, setToast] = useState<SyncState | null>(null);
  const doneSinceRef = useRef<number>(0);
  const seenRunRef = useRef<number>(-1);
  const mountedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function schedule(ms: number) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void poll(false), ms);
    }

    async function poll(first: boolean) {
      try {
        const res = await fetch("/api/app-sync", {
          method: first ? "POST" : "GET",
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          state?: SyncState;
        } | null;
        if (cancelled || !data?.ok || !data.state) {
          if (!cancelled) schedule(8000);
          return;
        }
        const next = data.state;
        setState(next);
        const opening = Date.now() - mountedAtRef.current < 20000;
        if (next.phase === "applying" && next.total > 0) {
          if (opening) setVisible(true);
          schedule(400);
          return;
        }
        if (next.phase === "checking") {
          schedule(opening ? 400 : 8000);
          return;
        }
        if (next.phase === "done" && next.total > 0) {
          const isNewRun = next.runId !== seenRunRef.current;
          if (isNewRun) {
            seenRunRef.current = next.runId;
            // Reflete na tela atual sem recarregar manualmente.
            router.refresh();
            if (!opening) setToast(next);
          }
          if (opening) {
            setVisible(true);
            if (!doneSinceRef.current) doneSinceRef.current = Date.now();
            const stayMs = next.rejected > 0 ? 9000 : 3500;
            if (Date.now() - doneSinceRef.current >= stayMs) setVisible(false);
          }
          schedule(8000);
          return;
        }
        // idle/error sem fila: nada aparece, mas continua vigiando.
        setVisible(false);
        schedule(8000);
      } catch {
        if (!cancelled) schedule(8000);
      }
    }

    // Ao voltar para a janela do programa, puxa a fila na hora
    // (o servidor tem trava curta para não repetir à toa).
    function onFocus() {
      void fetch("/api/app-sync", { method: "POST", cache: "no-store" })
        .then(() => poll(false))
        .catch(() => {});
    }
    function onVisibility() {
      if (document.visibilityState === "visible") onFocus();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    void poll(true);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aviso discreto some sozinho (mais tempo se houve recusa).
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.rejected > 0 ? 12000 : 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const toastEl = toast ? (
    <div
      className="fixed bottom-4 right-4 z-[90] w-[min(92vw,360px)] rounded-2xl border border-line bg-card p-4 shadow-2xl"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-2">
        <CloudDownload className="mt-0.5 h-5 w-5 shrink-0 text-[#2b8fff]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-ink">App Assistec System</p>
          <p className="text-sm text-muted">{toast.message}</p>
          {toast.details.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {toast.details.map((detail, index) => (
                <li key={index} className="flex items-start gap-1.5 text-[13px]">
                  {detail.status === "applied" ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden />
                  )}
                  <span className="text-ink">
                    {detail.label}
                    {detail.reason ? (
                      <span className="block text-xs text-muted">{detail.reason}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setToast(null)}
          aria-label="Fechar aviso"
          className="shrink-0 rounded-lg p-1 text-muted hover:text-ink"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  ) : null;

  if (!visible || !state || state.total === 0) return toastEl;

  const doneCount = state.applied + state.rejected;
  const percent =
    state.total > 0 ? Math.min(100, Math.round((doneCount / state.total) * 100)) : 0;
  const finished = state.phase === "done";

  return (
    <>
    {toastEl}
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="status"
      aria-live="polite"
      aria-label="Sincronizando com a nuvem"
    >
      <div className="w-full max-w-md rounded-3xl border border-line bg-card p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon.png"
            alt="Assistec System"
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 object-contain"
          />
          <div className="leading-tight">
            <p className="text-[13px] font-extrabold tracking-[0.04em] text-ink">
              ASSISTEC SYSTEM
            </p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
              App Assistec System
            </p>
          </div>
        </div>

        <h2 className="mt-5 flex items-center gap-2 text-lg font-bold text-ink">
          <CloudDownload className="h-5 w-5 text-[#2b8fff]" aria-hidden />
          Sincronizando com a nuvem
        </h2>
        <p className="mt-1 text-sm text-muted">
          {finished
            ? state.message
            : "Aplicando os pedidos feitos pelo celular que estavam aguardando o PC da loja…"}
        </p>

        <div
          className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={state.total}
          aria-valuenow={doneCount}
        >
          <div
            className="h-full rounded-full bg-[#2b8fff] transition-all duration-300"
            style={{ width: `${finished ? 100 : percent}%` }}
          />
        </div>
        <p className="mt-2 text-xs font-semibold text-muted">
          {doneCount} de {state.total}{" "}
          {state.total === 1 ? "pedido" : "pedidos"}
          {state.applied > 0 ? ` · ${state.applied} aplicado(s)` : ""}
          {state.rejected > 0 ? ` · ${state.rejected} recusado(s)` : ""}
        </p>

        {!finished && state.currentLabel ? (
          <p className="mt-3 truncate text-sm font-medium text-ink">
            {state.currentLabel}…
          </p>
        ) : null}

        {state.details.length > 0 ? (
          <ul className="mt-3 max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {state.details.map((detail, index) => (
              <li key={index} className="flex items-start gap-2 text-sm">
                {detail.status === "applied" ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                    aria-hidden
                  />
                ) : (
                  <XCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                    aria-hidden
                  />
                )}
                <span className="text-ink">
                  {detail.label}
                  {detail.reason ? (
                    <span className="block text-xs text-muted">{detail.reason}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
    </>
  );
}
