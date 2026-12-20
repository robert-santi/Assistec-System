"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "./ui";
import {
  activateLicenseAction,
  backupNowAction,
  cloudBackupNowAction,
  listCloudBackupsAction,
  requestRestoreAction,
  restoreCloudBackupAction,
  saveCloudBackupToggleAction,
  saveBackupDirAction,
  saveEmailConfigAction,
  sendTestEmailAction,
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

export type EmailCardConfig = {
  enabled: boolean;
  preset: "gmail" | "outlook" | "personalizado";
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user: string;
  hasPassword: boolean;
};

export function EmailCard({ config }: { config: EmailCardConfig }) {
  const [saveState, saveAction, savePending] = useActionState<ActionState, FormData>(
    saveEmailConfigAction,
    {}
  );
  const [testState, testAction, testPending] = useActionState<ActionState, FormData>(
    sendTestEmailAction,
    {}
  );
  const [preset, setPreset] = useState(config.preset);
  const [enabled, setEnabled] = useState(config.enabled);
  // Campos controlados: sem isso, o reset do formulário após salvar/testar
  // apagaria o que a pessoa digitou (inclusive ao mostrar um erro).
  const [from, setFrom] = useState(config.from);
  const [user, setUser] = useState(config.user);
  const [pass, setPass] = useState("");
  const [host, setHost] = useState(config.host);
  const [port, setPort] = useState(String(config.port));
  const [secure, setSecure] = useState(config.secure);
  // Depois de salvar/testar, o React reseta o formulário e os campos
  // controlados divergem do estado (toggle desmarca, preset volta).
  // Remontar o form a cada resultado força a tela a refletir o estado.
  const [formKey, setFormKey] = useState(0);
  useEffect(() => {
    if (saveState.ok || saveState.error || testState.ok || testState.error) {
      setFormKey((k) => k + 1);
    }
  }, [saveState, testState]);

  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Avisos por email
      </p>
      <p className="mb-4 text-sm text-muted">
        Quando uma OS é marcada como pronta, o cliente recebe um email
        automático avisando que o aparelho está pronto para retirada. O aviso
        no WhatsApp continua na fila do Painel, com 1 clique. A senha fica
        guardada só neste computador.
      </p>
      <form key={formKey} action={saveAction} className="space-y-3">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            name="enabled"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--brass)]"
          />
          Enviar email automático quando a OS ficar pronta
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Servidor de email</span>
            <Select
              name="preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value as EmailCardConfig["preset"])}
            >
              <option value="gmail">Gmail</option>
              <option value="outlook">Outlook / Hotmail</option>
              <option value="personalizado">Personalizado (outro provedor)</option>
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Email remetente</span>
            <Input
              name="from"
              type="email"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="loja@gmail.com"
              autoComplete="off"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">Usuário</span>
            <Input
              name="user"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="geralmente o próprio email"
              autoComplete="off"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">
              Senha{config.hasPassword ? " (já salva — deixe em branco para manter)" : ""}
            </span>
            <Input
              name="pass"
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              placeholder={config.hasPassword ? "••••••••" : "senha de app do email"}
              autoComplete="new-password"
            />
          </label>
        </div>
        {preset === "personalizado" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Servidor SMTP (host)</span>
              <Input
                name="host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="smtp.provedor.com.br"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted">Porta</span>
              <Input
                name="port"
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="587"
              />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm text-ink">
              <input
                type="checkbox"
                name="secure"
                checked={secure}
                onChange={(e) => setSecure(e.target.checked)}
                className="h-4 w-4 accent-[var(--brass)]"
              />
              Conexão segura (SSL, porta 465)
            </label>
          </div>
        )}
        <p className="text-xs text-muted">
          No Gmail e no Outlook, a senha normal da conta não funciona para
          envio: crie uma <span className="text-ink">senha de app</span> nas
          configurações de segurança da conta e use ela aqui.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={savePending}>
            {savePending ? "Salvando..." : "Salvar"}
          </Button>
          <Button
            type="submit"
            variant="outline"
            formAction={testAction}
            disabled={testPending}
          >
            {testPending ? "Enviando teste..." : "Enviar email de teste"}
          </Button>
        </div>
        <Feedback state={saveState} />
        <Feedback state={testState} />
      </form>
    </div>
  );
}


export type CloudBackupCardStatus = {
  configured: boolean;
  enabled: boolean;
  hasLicense: boolean;
  lastUpload: string | null;
  lastError: string | null;
  keep: number;
};

type CloudItem = { name: string; size: number; createdAt: string };

export function CloudBackupCard({ status }: { status: CloudBackupCardStatus }) {
  const [toggleState, toggleAction, togglePending] = useActionState<ActionState, FormData>(
    saveCloudBackupToggleAction,
    {}
  );
  const [nowState, setNowState] = useState<ActionState>({});
  const [restoreState, setRestoreState] = useState<ActionState>({});
  const [items, setItems] = useState<CloudItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function backupNow() {
    startTransition(async () => {
      setNowState(await cloudBackupNowAction());
    });
  }

  function loadList() {
    startTransition(async () => {
      const result = await listCloudBackupsAction();
      if (result.ok) {
        setItems(result.backups);
        setListError(null);
      } else {
        setListError(result.error);
      }
    });
  }

  function restore(item: CloudItem) {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("name", item.name);
      const result = await restoreCloudBackupAction({}, fd);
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
        Backup na nuvem
      </p>
      <p className="mb-4 text-sm leading-relaxed text-muted">
        Uma cópia <span className="text-ink">criptografada</span> do banco sobe todo dia
        para a nuvem (últimos {status.keep} guardados). Se este computador queimar ou for
        roubado, você instala o programa em outro, ativa a mesma chave de licença e
        restaura tudo. As <span className="text-ink">fotos das OS não sobem</span> — elas
        ficam só neste computador, para a nuvem continuar barata. Último envio:{" "}
        <span className="text-ink">{status.lastUpload ?? "nenhum ainda"}</span>
      </p>
      {!status.configured && (
        <p className="mb-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          A nuvem do Assistec ainda não foi configurada neste programa. O backup local
          continua funcionando normalmente.
        </p>
      )}
      {status.configured && !status.hasLicense && (
        <p className="mb-3 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          O backup na nuvem precisa de uma licença ativa. Ative sua chave no cartão
          Licença, aqui embaixo.
        </p>
      )}
      {status.lastError && (
        <p className="mb-3 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          O último envio para a nuvem falhou: {status.lastError}
        </p>
      )}
      <form action={toggleAction} className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={status.enabled}
            className="h-4 w-4 accent-[var(--brass)]"
          />
          Enviar backup para a nuvem todo dia ao abrir
        </label>
        <Button type="submit" variant="outline" disabled={togglePending}>
          Salvar
        </Button>
        <Button
          type="button"
          onClick={backupNow}
          disabled={pending || !status.configured || !status.hasLicense}
        >
          {pending ? "Enviando..." : "Enviar backup agora"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={loadList}
          disabled={pending || !status.configured || !status.hasLicense}
        >
          Ver backups na nuvem
        </Button>
      </form>
      <Feedback state={toggleState} />
      <Feedback state={nowState} />
      <Feedback state={restoreState} />
      {listError && <p className="mt-2 text-sm text-danger">{listError}</p>}
      {items !== null && items.length === 0 && (
        <p className="mt-3 text-sm text-muted">Nenhum backup na nuvem ainda.</p>
      )}
      {items !== null && items.length > 0 && (
        <ul className="mt-4 divide-y divide-line text-sm">
          {items.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-mono text-xs text-ink">{b.name}</p>
                <p className="text-xs text-muted">
                  {b.createdAt
                    ? new Date(b.createdAt).toLocaleString("pt-BR")
                    : ""}{" "}
                  · {Math.max(1, Math.round(b.size / 1024)).toLocaleString("pt-BR")} KB
                </p>
              </div>
              {confirming === b.name ? (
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
                <Button size="sm" variant="outline" onClick={() => setConfirming(b.name)}>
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
