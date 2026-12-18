"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "./ui";
import {
  activateLicenseAction,
  backupNowAction,
  requestRestoreAction,
  saveBackupDirAction,
  type ActionState,
} from "@/lib/actions/system";

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <p className="mt-2 text-sm text-danger">{state.error}</p>;
  if (state.message) return <p className="mt-2 text-sm text-ok">{state.message}</p>;
  return null;
}

export function ActivationForm({ redirectAfter = false }: { redirectAfter?: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ActionState, FormData>(
    activateLicenseAction,
    {}
  );
  useEffect(() => {
    if (state.ok && redirectAfter) router.push("/");
  }, [state.ok, redirectAfter, router]);
  return (
    <form action={action} className="space-y-3">
      <Input
        name="key"
        placeholder="AST1-XXXXX-XXXXX-..."
        autoComplete="off"
        className="font-mono text-xs"
        required
      />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Ativando..." : "Ativar licença"}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export function LicenseCard({ statusText }: { statusText: string }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Licença
      </p>
      <p className="mb-4 text-sm text-ink">{statusText}</p>
      <ActivationForm />
    </div>
  );
}

export type BackupItem = { name: string; path: string; sizeKb: number; when: string };

export function BackupCard({
  dir,
  defaultDir,
  lastBackup,
  lastError,
  backups,
}: {
  dir: string;
  defaultDir: string;
  lastBackup: string | null;
  lastError: string | null;
  backups: BackupItem[];
}) {
  const [dirState, dirAction, dirPending] = useActionState<ActionState, FormData>(
    saveBackupDirAction,
    {}
  );
  const [nowState, setNowState] = useState<ActionState>({});
  const [restoreState, setRestoreState] = useState<ActionState>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function backupNow() {
    startTransition(async () => {
      setNowState(await backupNowAction());
    });
  }

  function restore(item: BackupItem) {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("path", item.path);
      const result = await requestRestoreAction({}, fd);
      setRestoreState(result);
      setConfirming(null);
      if (result.ok && window.assistec?.restartForRestore) {
        await window.assistec.restartForRestore();
      }
    });
  }

  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Backup automático
      </p>
      <p className="mb-4 text-sm text-muted">
        Uma cópia do banco é feita todo dia ao abrir o programa (últimos 14 dias
        guardados). Último backup:{" "}
        <span className="text-ink">{lastBackup ?? "nenhum ainda"}</span>
      </p>
      {lastError && (
        <p className="mb-3 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          O último backup falhou: {lastError}
        </p>
      )}
      <form action={dirAction} className="flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1">
          <span className="mb-1 block text-xs text-muted">
            Pasta dos backups (vazio = padrão: {defaultDir})
          </span>
          <Input name="dir" defaultValue={dir} placeholder={defaultDir} />
        </label>
        <Button type="submit" variant="outline" disabled={dirPending}>
          Salvar pasta
        </Button>
        <Button type="button" onClick={backupNow} disabled={pending}>
          {pending ? "Fazendo..." : "Fazer backup agora"}
        </Button>
      </form>
      <Feedback state={dirState} />
      <Feedback state={nowState} />
      <Feedback state={restoreState} />
      {backups.length > 0 && (
        <ul className="mt-4 divide-y divide-line text-sm">
          {backups.map((b) => (
            <li key={b.path} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-mono text-xs text-ink">{b.name}</p>
                <p className="text-xs text-muted">
                  {b.when} · {b.sizeKb.toLocaleString("pt-BR")} KB
                </p>
              </div>
              {confirming === b.path ? (
                <span className="flex items-center gap-2">
                  <span className="text-xs text-danger">
                    Substituir os dados atuais e reiniciar?
                  </span>
                  <Button size="sm" variant="danger" disabled={pending} onClick={() => restore(b)}>
                    Sim, restaurar
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                    Cancelar
                  </Button>
                </span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setConfirming(b.path)}>
                  Restaurar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
