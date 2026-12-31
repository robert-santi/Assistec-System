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
  deactivateAppEmployeeAction,
  revokeOwnerPanelSessionsAction,
  saveEmailConfigAction,
  saveOwnerPanelAccountAction,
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

export type BackupItem = {
  name: string;
  path: string;
  sizeKb: number;
  when: string;
  label?: string;
};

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
                {b.label && <p className="text-xs font-semibold text-ink">{b.label}</p>}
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
        Quando uma OS entra na bancada, o cliente recebe por email o link
        para acompanhar o reparo (plano Completo); quando fica pronta,
        recebe o aviso de retirada. O aviso no WhatsApp continua na fila do
        Painel, com 1 clique. A senha fica guardada só neste computador,
        fora do banco e dos backups.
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
          Enviar emails automáticos ao cliente (link de acompanhamento e OS pronta)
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
              placeholder={config.hasPassword ? "••••••••" : preset === "gmail" ? "senha de app de 16 letras" : "senha de app do email"}
              autoComplete="new-password"
            />
          </label>
        </div>
        {preset === "gmail" && (
          <div className="rounded-xl border border-line bg-paper-2/60 px-4 py-3 text-sm">
            <p className="mb-2 font-semibold text-ink">
              Como gerar a senha de app do Gmail (uma vez só)
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-muted">
              <li>
                Entre na conta Google da loja e ative a{" "}
                <a
                  href="https://myaccount.google.com/signinoptions/two-step-verification"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-brass hover:underline"
                >
                  verificação em duas etapas
                </a>{" "}
                — sem ela, o Google não deixa criar senha de app.
              </li>
              <li>
                Abra a página{" "}
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-brass hover:underline"
                >
                  Senhas de app do Google
                </a>
                , dê um nome (ex.: Assistec) e clique em Criar.
              </li>
              <li>
                O Google mostra uma senha de <strong className="text-ink">16 letras</strong>.
                Copie e cole no campo Senha aqui embaixo — pode colar com os
                espaços, o programa limpa. Não é a senha normal da conta.
              </li>
              <li>
                Preencha o email da loja, salve e clique em{" "}
                <strong className="text-ink">Enviar email de teste</strong> para
                confirmar que chegou.
              </li>
            </ol>
          </div>
        )}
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
        {preset !== "gmail" && (
          <p className="text-xs text-muted">
            No Outlook, a senha normal da conta também não funciona para
            envio: crie uma <span className="text-ink">senha de app</span> nas
            configurações de segurança da conta e use ela aqui.
          </p>
        )}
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
        ficam só neste computador. Último envio:{" "}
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

// Painel do administrador (Fase 1): conta do dono criada pelo ADMIN local.
// A senha é própria do painel e só o hash forte fica no servidor; a senha
// de funcionário deste programa nunca sobe para a nuvem.
export function OwnerPanelCard({
  registeredEmail,
  isAdmin,
}: {
  registeredEmail: string;
  isAdmin: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveOwnerPanelAccountAction,
    {}
  );
  const [revokeState, setRevokeState] = useState<ActionState>({});
  const [revoking, startRevoke] = useTransition();
  const [employeeState, employeeAction, employeePending] = useActionState<
    ActionState,
    FormData
  >(saveOwnerPanelAccountAction, {});
  const [deactivateState, deactivateAction, deactivatePending] = useActionState<
    ActionState,
    FormData
  >(deactivateAppEmployeeAction, {});
  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        App Assistec System
      </p>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        Acompanhe e movimente a loja pelo celular em{" "}
        <span className="font-semibold text-ink">painel.assistecsystem.com.br</span>,
        entrando com o email e a senha do dono — ou com a chave de licença.
        Crie o acesso aqui: a senha é só do painel (mínimo 10 caracteres, com
        letras e números) e não precisa ser a mesma do programa.{" "}
        {registeredEmail
          ? `Acesso já criado para ${registeredEmail}. Para trocar email ou senha, preencha de novo — as sessões abertas são encerradas.`
          : "Nenhum acesso criado ainda nesta loja."}
      </p>
      {!isAdmin ? (
        <p className="text-sm text-muted">
          Só o administrador pode criar ou trocar o acesso do painel.
        </p>
      ) : (
        <>
          <form action={action} className="max-w-md space-y-3">
            <div>
              <label htmlFor="owner-panel-email" className="mb-1 block text-sm font-medium">
                Email do dono
              </label>
              <Input
                id="owner-panel-email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={registeredEmail}
                placeholder="dono@minhaloja.com.br"
                required
              />
            </div>
            <div>
              <label htmlFor="owner-panel-password" className="mb-1 block text-sm font-medium">
                Senha do painel
              </label>
              <Input
                id="owner-panel-password"
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="Pelo menos 10 caracteres, letras e números"
                required
              />
            </div>
            <div>
              <label htmlFor="owner-panel-confirm" className="mb-1 block text-sm font-medium">
                Repita a senha do painel
              </label>
              <Input
                id="owner-panel-confirm"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending
                ? "Salvando acesso..."
                : registeredEmail
                  ? "Trocar email/senha do painel"
                  : "Criar acesso do painel"}
            </Button>
            <Feedback state={state} />
          </form>
          <div className="mt-6 border-t border-line pt-5">
            <p className="mb-1 text-sm font-semibold text-ink">
              Funcionário no app
            </p>
            <p className="mb-4 max-w-2xl text-sm text-muted">
              Crie um acesso próprio para o funcionário, só com o que ele
              pode ver e fazer pelo celular. A senha é só do app — a senha
              dele neste programa nunca sobe para a nuvem. Para trocar
              senha ou permissões, preencha de novo com o mesmo email.
            </p>
            <form action={employeeAction} className="max-w-md space-y-3">
              <input type="hidden" name="role" value="funcionario" />
              <div>
                <label htmlFor="app-employee-email" className="mb-1 block text-sm font-medium">
                  Email do funcionário
                </label>
                <Input
                  id="app-employee-email"
                  name="email"
                  type="email"
                  autoComplete="off"
                  placeholder="funcionario@minhaloja.com.br"
                  required
                />
              </div>
              <div>
                <label htmlFor="app-employee-password" className="mb-1 block text-sm font-medium">
                  Senha do app
                </label>
                <Input
                  id="app-employee-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Pelo menos 10 caracteres, letras e números"
                  required
                />
              </div>
              <div>
                <label htmlFor="app-employee-confirm" className="mb-1 block text-sm font-medium">
                  Repita a senha do app
                </label>
                <Input
                  id="app-employee-confirm"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">
                  O que ele pode ver e fazer
                </legend>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  {[
                    ["perm_os", "Ordens de serviço"],
                    ["perm_clientes", "Clientes"],
                    ["perm_estoque", "Estoque"],
                    ["perm_vendas", "Vender pelo app"],
                    ["perm_financeiro", "Financeiro e caixa"],
                  ].map(([name, label]) => (
                    <label key={name} className="flex items-center gap-2">
                      <input type="checkbox" name={name} className="h-4 w-4" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button type="submit" disabled={employeePending}>
                {employeePending ? "Salvando funcionário..." : "Criar/trocar acesso do funcionário"}
              </Button>
              <Feedback state={employeeState} />
            </form>
            <form action={deactivateAction} className="mt-4 flex max-w-md items-end gap-2">
              <div className="flex-1">
                <label htmlFor="app-employee-deactivate" className="mb-1 block text-sm font-medium">
                  Desativar funcionário (email)
                </label>
                <Input
                  id="app-employee-deactivate"
                  name="email"
                  type="email"
                  autoComplete="off"
                  placeholder="funcionario@minhaloja.com.br"
                  required
                />
              </div>
              <Button type="submit" variant="outline" disabled={deactivatePending}>
                {deactivatePending ? "Desativando..." : "Desativar"}
              </Button>
            </form>
            <Feedback state={deactivateState} />
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-2 text-sm text-muted">
              Perdeu o celular ou alguém entrou no app? Encerre todas as
              sessões abertas agora. Esquecer a senha do painel se resolve
              aqui, trocando a senha, ou no próprio painel com a chave de
              licença.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={revoking}
              onClick={() =>
                startRevoke(async () =>
                  setRevokeState(await revokeOwnerPanelSessionsAction())
                )
              }
            >
              {revoking ? "Encerrando..." : "Encerrar sessões do painel"}
            </Button>
            <Feedback state={revokeState} />
          </div>
        </>
      )}
    </div>
  );
}
