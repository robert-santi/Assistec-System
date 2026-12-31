import fs from "fs";
import path from "path";
import { dataDir, deviceHash, getActivatedLicense, hasCompletoPlan } from "./license";
import { ownerApiUrl, ownerPublishableKey } from "./owner-sync";
import { writePrivateFileSync } from "./secure-file";

// Conta do dono e dos funcionários no App Assistec System (Fase 1 +
// Fase D): email + senha próprios do app, criados a partir daqui
// (Configurações, só ADMIN). Funcionário tem permissões próprias
// (os/clientes/estoque/vendas/financeiro) conferidas no servidor.
//
// Segurança: a senha digitada aqui viaja uma única vez, por HTTPS, para a
// Edge Function `owner-panel`, que guarda só o hash forte (PBKDF2) no
// servidor. Ela NUNCA é a senha/hash local de funcionário (nada do banco
// local sobe), nunca fica gravada neste computador e nunca vai para
// backup. Localmente guardamos só o email cadastrado, para a tela de
// Configurações mostrar o estado sem chamar a rede.
//
// A prova de que quem cadastra é a loja é a mesma do espelho: chave de
// licença ativada + aparelho confirmado no servidor de licenças. Trocar
// email/senha por aqui derruba as sessões abertas do painel.

export type OwnerPanelAccountState = {
  email?: string;
  registeredAt?: string;
  updatedAt?: string;
};

const API_TIMEOUT_MS = 15_000;

function statePath() {
  return path.join(dataDir(), "owner-panel-account.json");
}

export function readOwnerPanelAccountState(): OwnerPanelAccountState {
  try {
    return JSON.parse(
      fs.readFileSync(statePath(), "utf8")
    ) as OwnerPanelAccountState;
  } catch {
    return {};
  }
}

function writeOwnerPanelAccountState(patch: OwnerPanelAccountState) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    writePrivateFileSync(
      statePath(),
      JSON.stringify({ ...readOwnerPanelAccountState(), ...patch }, null, 2)
    );
  } catch {
    /* estado local é só para a tela; a conta vive no servidor */
  }
}

export function normalizeOwnerEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidOwnerEmail(email: string): boolean {
  return (
    email.length >= 5 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  );
}

type OwnerApiResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

async function callOwnerPanel(
  action: string,
  extra: Record<string, unknown>
): Promise<OwnerApiResult> {
  const license = getActivatedLicense();
  if (!license) {
    return {
      ok: false,
      error:
        "Ative a chave de licença do plano Completo neste computador antes de criar o acesso do painel.",
    };
  }
  if (!hasCompletoPlan()) {
      return {
        ok: false,
        error:
          "O painel do administrador faz parte do plano Completo (R$ 79,90/mês). No Essencial o programa continua completo no computador da loja.",
      };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(ownerApiUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: ownerPublishableKey(),
      },
      body: JSON.stringify({
        action,
        licenseKey: license.key,
        deviceHash: deviceHash(),
        ...extra,
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (data?.ok === true) return { ok: true, data };
    const reason = typeof data?.reason === "string" ? data.reason : "";
    const message = typeof data?.message === "string" ? data.message : "";
    if (message) return { ok: false, error: message };
    if (reason === "plan_essencial") {
      return {
        ok: false,
        error:
          "O painel do administrador faz parte do plano Completo (R$ 79,90/mês).",
      };
    }
    if (reason === "rate_limited") {
      return {
        ok: false,
        error: "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.",
      };
    }
    if (reason === "weak_password") {
      return {
        ok: false,
        error: "Senha muito curta: use pelo menos 10 caracteres, com letras e números.",
      };
    }
    if (reason === "invalid_email") {
      return { ok: false, error: "Confira o email: ele parece incompleto." };
    }
    return {
      ok: false,
      error:
        "Não deu para falar com o painel agora. Confira a internet e a licença ativada e tente de novo.",
    };
  } catch {
    return {
      ok: false,
      error:
        "Não deu para falar com o painel agora. Confira a internet deste computador e tente de novo.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export type AppPermissions = {
  os: boolean;
  clientes: boolean;
  estoque: boolean;
  vendas: boolean;
  financeiro: boolean;
};

/**
 * Cria ou atualiza (email/senha/permissões) a conta do dono ou de um
 * funcionário. Derruba as sessões daquela conta (a do dono derruba
 * todas). A senha é própria do app: nunca é a senha local de ninguém.
 */
export async function registerOwnerPanelAccount(
  email: string,
  password: string,
  opts?: { role?: "dono" | "funcionario"; permissions?: AppPermissions }
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const normalized = normalizeOwnerEmail(email);
  const role = opts?.role === "funcionario" ? "funcionario" : "dono";
  const result = await callOwnerPanel("account_register", {
    email: normalized,
    password,
    role,
    permissions: opts?.permissions,
  });
  if (!result.ok) return result;
  if (role === "dono") {
    const now = new Date().toISOString();
    writeOwnerPanelAccountState({
      email: normalized,
      registeredAt: readOwnerPanelAccountState().registeredAt || now,
      updatedAt: now,
    });
  }
  return { ok: true, email: normalized };
}

/** Desativa um funcionário do app: não entra mais, sessões caem. */
export async function deactivateAppEmployee(
  email: string
): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const normalized = normalizeOwnerEmail(email);
  const result = await callOwnerPanel("account_deactivate", {
    email: normalized,
  });
  return result.ok ? { ok: true, email: normalized } : result;
}

/** Estado no servidor (email cadastrado), sem expor senha/hash. */
export async function fetchOwnerPanelAccountStatus(): Promise<
  | { ok: true; registered: boolean; email: string }
  | { ok: false; error: string }
> {
  const result = await callOwnerPanel("account_status", {});
  if (!result.ok) return result;
  const email =
    typeof result.data.email === "string" ? result.data.email : "";
  if (result.data.registered === true && email) {
    writeOwnerPanelAccountState({ email });
  }
  return { ok: true, registered: result.data.registered === true, email };
}

/** Derruba todas as sessões abertas do painel desta loja. */
export async function revokeOwnerPanelSessions(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const result = await callOwnerPanel("account_revoke_sessions", {});
  return result.ok ? { ok: true } : result;
}
