import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { writePrivateFileSync } from "./secure-file";

// Licença: chaves assinadas com ed25519 (verificação local) + validação
// online no servidor de licenças, que amarra a chave a 1 PC, permite
// revogar uma venda e registra o período de teste por dispositivo.
// Só a chave PÚBLICA ed25519 fica no programa; a privada fica fora do
// repositório, com o dono do produto.
// Formato da chave: AST1-XXXXX-... (base32 de [len:2][payload JSON][assinatura])
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnKgjeDQer/bWBu9k0Fr5SYNp/JnlQwr3heW5+ebw15o=
-----END PUBLIC KEY-----`;

export const TRIAL_DAYS = 15;

// ---- Planos (decisão do Robert, 27/12/2026) -------------------------------
// Essencial R$ 49,90/mês: programa completo local. Completo R$ 79,90/mês:
// + backup na nuvem, acompanhar OS, painel do administrador e fiscal.
// Quem decide é o plano assinado dentro da chave (payload.p): chaves novas
// nascem com p="essencial" ou p="completo". Chaves antigas (p="vitalicia",
// "assinatura", "12 meses"...) são de antes dos planos e valem como
// Completo — ninguém que já usa perde recurso ao atualizar o programa.
// O teste de 15 dias é Completo, para a loja conhecer a nuvem antes de
// escolher (os recursos de nuvem continuam precisando da chave ativada,
// porque é ela que identifica a loja no servidor).
export type PlanTier = "essencial" | "completo";

export const PLAN_PRICES: Record<PlanTier, string> = {
  essencial: "R$ 49,90/mês",
  completo: "R$ 79,90/mês",
};

export const SALES_WHATSAPP = "5551993508168";
export const SALES_WHATSAPP_LABEL = "(51) 99350-8168";

export function planTierFromPayloadPlan(plan: string | null | undefined): PlanTier {
  const normalized = (plan || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (normalized.includes("essencial")) return "essencial";
  // "completo" e qualquer plano antigo/desconhecido: Completo (compat).
  return "completo";
}

export function planLabel(tier: PlanTier): string {
  return tier === "essencial" ? "Essencial" : "Completo";
}

/** Plano vigente neste PC (teste = Completo; sem chave válida = Essencial). */
export function getPlanTier(): PlanTier {
  const status = getLicenseStatus();
  if (status.kind === "trial") return "completo";
  if (status.kind === "active") return planTierFromPayloadPlan(status.payload.p);
  if (status.payload) return planTierFromPayloadPlan(status.payload.p);
  return "essencial";
}

export function hasCompletoPlan(): boolean {
  return getPlanTier() === "completo";
}

export const PLAN_LOCKED_MESSAGE =
  "Este recurso faz parte do plano Completo (R$ 79,90/mês). No Essencial, o programa local continua completo — OS, caixa, estoque e etiquetas sem limite.";


// Servidor de licenças (Edge Function). A chave abaixo é a publishable
// (pública) do Supabase — pode ficar no programa. Nenhuma chave secreta
// (service_role/secret) existe no programa.
const LICENSE_API_URL_DEFAULT =
  "https://jsaefyblivvfbevnsasr.supabase.co/functions/v1/license";
const LICENSE_API_PUBLISHABLE_KEY =
  "sb_publishable_Aew95jJDP0ZpeU9kBvlSxQ_aHmIf3Z6";

// Regras da conferência online:
// - reconfere ao abrir/usar se a última conferência bem-sucedida tiver
//   mais de 1 dia (e houver internet);
// - sem internet, libera até o menor entre a validade da chave e 15 dias
//   após a última conferência bem-sucedida; passado isso, bloqueia na
//   tela de ativação pedindo conexão;
// - tentativas automáticas falhas/bloqueadas esperam pelo menos 15 min
//   entre si, para refresh não martelar o servidor (colar a chave na
//   tela de ativação sempre força uma conferência nova).
const DAY_MS = 24 * 60 * 60 * 1000;
const ONLINE_RECHECK_AFTER_MS = DAY_MS;
const OFFLINE_GRACE_MS = 15 * DAY_MS;
const ONLINE_ATTEMPT_THROTTLE_MS = 15 * 60 * 1000;
const LICENSE_API_TIMEOUT_MS = 8000;

export type LicensePayload = {
  v: number;
  id?: string; // identificador único da chave (v2+); ausente nas chaves v1
  n: string; // cliente
  p: string; // plano
  i: string; // emissão (AAAA-MM-DD)
  e: string | null; // validade (AAAA-MM-DD) ou null = vitalícia
};

type OnlineBlock = {
  reason: string;
  message: string;
  at: string;
  // A que chave o bloqueio se refere (recusar uma chave nova colada nas
  // Configurações não pode bloquear a licença válida já ativada).
  keyId?: string | null;
  keyFingerprint?: string;
};

type LicenseState = {
  firstSeenAt: string;
  lastSeenAt: string;
  key?: string;
  activatedAt?: string;
  // Cache da validação online (license.json). Todos opcionais: arquivos
  // gravados por versões anteriores continuam válidos sem migração.
  onlineLastOkAt?: string; // última conferência online bem-sucedida da chave
  onlineLastAttemptAt?: string; // última tentativa de conferência da chave
  onlineBlock?: OnlineBlock | null; // recusa do servidor (revogada, outro PC...)
  onlineGraceBaseAt?: string; // base da folga offline p/ chave pré-validação online
  serverLicenseExpiresAt?: string | null; // validade informada pelo servidor
  serverTrialStartedAt?: string; // início do teste segundo o servidor
  serverTrialExpiresAt?: string; // fim do teste segundo o servidor
  serverTrialExpired?: boolean; // servidor disse que o teste já acabou
  trialLastOkAt?: string; // última conferência online bem-sucedida do teste
  trialLastAttemptAt?: string; // última tentativa de registrar/conferir o teste
};

export type LicenseStatus =
  | {
      kind: "trial";
      daysLeft: number;
      expiresAt: Date;
      lastOnlineCheckAt: string | null;
    }
  | {
      kind: "active";
      payload: LicensePayload;
      expiresAt: Date | null;
      lastOnlineCheckAt: string | null;
    }
  | {
      kind: "expired";
      reason: "trial" | "license" | "clock" | "online_block" | "offline";
      payload?: LicensePayload;
      message: string;
      onlineReason?: string;
      lastOnlineCheckAt: string | null;
    };

export function dataDir() {
  if (process.env.ASSISTEC_DATA_DIR) return process.env.ASSISTEC_DATA_DIR;
  const url = process.env.DATABASE_URL || "";
  if (url.startsWith("file:")) {
    const p = url.slice(5);
    if (path.isAbsolute(p)) return path.dirname(p);
  }
  return path.join(process.cwd(), ".assistec-data");
}

function statePath() {
  return path.join(dataDir(), "license.json");
}

function readState(): LicenseState | null {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8")) as LicenseState;
  } catch {
    return null;
  }
}

function writeState(state: LicenseState) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    writePrivateFileSync(statePath(), JSON.stringify(state, null, 2));
  } catch {
    // Sem permissão de escrita não pode travar o programa.
  }
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text: string): Buffer | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text) {
    const idx = B32.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function cleanKey(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/^\s*AST1-?/, "")
    .replace(/[^A-Z2-7]/g, "");
}

export function parseLicenseKey(
  raw: string
): { ok: true; payload: LicensePayload } | { ok: false; error: string } {
  const body = cleanKey(raw);
  const buf = base32Decode(body);
  if (!buf || buf.length < 2 + 64) {
    return { ok: false, error: "Chave inválida. Confira se copiou a chave inteira." };
  }
  const payloadLen = buf.readUInt16BE(0);
  if (buf.length !== 2 + payloadLen + 64) {
    return { ok: false, error: "Chave inválida. Confira se copiou a chave inteira." };
  }
  const payloadBytes = buf.subarray(2, 2 + payloadLen);
  const sig = buf.subarray(2 + payloadLen);
  let valid = false;
  try {
    valid = crypto.verify(null, payloadBytes, PUBLIC_KEY_PEM, sig);
  } catch {
    valid = false;
  }
  if (!valid) {
    return { ok: false, error: "Chave inválida. Confira se copiou a chave inteira." };
  }
  try {
    const payload = JSON.parse(payloadBytes.toString("utf8")) as LicensePayload;
    // v2+ exige o id único (é ele que o registro online usa para amarrar a
    // chave a 1 PC e revogar uma venda específica). v1 continua aceita para
    // não invalidar chave já emitida.
    const idOk =
      payload.v >= 2
        ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.id || "")
        : true;
    if (!idOk || !payload.n || (payload.e !== null && !/^\d{4}-\d{2}-\d{2}$/.test(payload.e || ""))) {
      return { ok: false, error: "Chave inválida. Confira se copiou a chave inteira." };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false, error: "Chave inválida. Confira se copiou a chave inteira." };
  }
}

function endOfDay(isoDate: string) {
  return new Date(`${isoDate}T23:59:59`);
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? endOfDay(value) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateBr(d: Date) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" }).format(d);
}

function reasonMessage(reason: string): string {
  switch (reason) {
    case "device_limit":
      return "Esta chave já está ativada em outro computador. Fale com o suporte para liberar a troca de computador.";
    case "revoked":
      return "Esta licença foi revogada ou bloqueada pelo suporte. Fale com o suporte para regularizar.";
    case "expired":
      return "Esta licença venceu. Peça uma chave nova para continuar usando.";
    case "not_found":
      return "Esta chave não foi encontrada no servidor de licenças. Confira se copiou a chave inteira ou fale com o suporte.";
    case "invalid_key":
      return "Chave inválida. Confira se copiou a chave inteira.";
    case "invalid_device":
      return "Não foi possível identificar este computador para validar a licença. Feche e abra o programa e tente novamente; se continuar, fale com o suporte.";
    default:
      return "O servidor de licenças recusou esta chave. Fale com o suporte.";
  }
}

function keyFingerprint(rawKey: string): string {
  return crypto.createHash("sha256").update(cleanKey(rawKey), "utf8").digest("hex");
}

function blockApplies(
  block: OnlineBlock | null | undefined,
  rawKey: string,
  payload: LicensePayload
): block is OnlineBlock {
  if (!block) return false;
  if (block.keyFingerprint) return block.keyFingerprint === keyFingerprint(rawKey);
  if (block.keyId) return block.keyId === (payload.id || null);
  return true;
}

// ---- Identidade do dispositivo -------------------------------------------
// No desktop, quem calcula é o desktop/main.js (MachineGuid do Windows) e
// entrega só o hash por ASSISTEC_DEVICE_HASH. O fallback abaixo (UUID
// persistido na pasta de dados, mesmo arquivo device-id.json do main.js)
// cobre rodar o servidor sem o Electron e garante que a ativação nunca
// fique sem identidade de dispositivo.
export function deviceHash(): string {
  const fromEnv = (process.env.ASSISTEC_DEVICE_HASH || "").trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(fromEnv)) return fromEnv;
  const file = path.join(dataDir(), "device-id.json");
  let id = "";
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { deviceId?: string };
    id = String(saved.deviceId || "")
      .trim()
      .replace(/^\{/, "")
      .replace(/\}$/, "")
      .toLowerCase();
  } catch {
    id = "";
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    id = crypto.randomUUID().toLowerCase();
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      writePrivateFileSync(file, JSON.stringify({ deviceId: id }, null, 2));
    } catch {
      /* sem persistir, vale só para esta execução */
    }
  }
  return crypto
    .createHash("sha256")
    .update(`assistec-device-v1:${id}`, "utf8")
    .digest("hex");
}

export function deviceLabel(): string {
  const fromEnv = (process.env.ASSISTEC_DEVICE_LABEL || "").trim();
  const label = fromEnv || `${os.hostname()} (${process.platform})`;
  return label.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
}

function appVersion(): string | undefined {
  return (
    process.env.ASSISTEC_APP_VERSION?.trim() ||
    process.env.npm_package_version?.trim() ||
    undefined
  );
}

// ---- Chamada ao servidor de licenças --------------------------------------
type LicenseApiResult =
  | { kind: "ok"; data: Record<string, unknown> }
  | { kind: "refused"; reason: string }
  | { kind: "unavailable" }; // sem internet, timeout, 5xx ou resposta ilegível

async function callLicenseApi(
  body: Record<string, unknown>
): Promise<LicenseApiResult> {
  // Override só por variável de ambiente, para teste local/offline
  // (mock do servidor). No programa instalado vale a URL oficial.
  const url = process.env.ASSISTEC_LICENSE_API_URL?.trim() || LICENSE_API_URL_DEFAULT;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LICENSE_API_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: LICENSE_API_PUBLISHABLE_KEY,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
    // Erro do servidor (5xx) ou resposta ilegível nunca bloqueia ninguém:
    // é tratado como "não deu para conferir agora".
    if (res.status >= 500 || !data) return { kind: "unavailable" };
    if (data.ok === true) return { kind: "ok", data };
    // Respostas de negócio podem vir 200 ou 4xx com { ok: false, reason }.
    // Só razões de licença contam como recusa; erro de configuração do
    // cliente/servidor (ex.: publishable rotacionada) é "indisponível" e
    // nunca bloqueia uma licença válida pela folga offline.
    const refusalReasons = new Set([
      "device_limit",
      "revoked",
      "expired",
      "not_found",
      "invalid_key",
      "invalid_device",
    ]);
    if (
      data.ok === false &&
      typeof data.reason === "string" &&
      refusalReasons.has(data.reason)
    ) {
      return { kind: "refused", reason: data.reason };
    }
    // Trial tolerante: aceita resposta sem "ok" se trouxer o fim do teste.
    if (body.action === "trial" && data.ok === undefined && typeof data.expires_at === "string") {
      return { kind: "ok", data };
    }
    return { kind: "unavailable" };
  } catch {
    // Sem internet / DNS / timeout: indisponível, sem logar segredo nenhum.
    return { kind: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

function validateBody(rawKey: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    action: "validate",
    key: rawKey.trim(),
    device_hash: deviceHash(),
    device_label: deviceLabel(),
  };
  const version = appVersion();
  if (version) body.app_version = version;
  return body;
}

function trialBody(): Record<string, unknown> {
  const body: Record<string, unknown> = {
    action: "trial",
    device_hash: deviceHash(),
    device_label: deviceLabel(),
  };
  const version = appVersion();
  if (version) body.app_version = version;
  return body;
}

// ---- Estado / status -------------------------------------------------------
function loadState(now: Date): { state: LicenseState; clockBack: boolean } {
  let state = readState();
  if (!state) {
    // Primeira abertura da versão com licença: começa o teste de 15 dias.
    // Instalações existentes ganham o teste a partir daqui, sem trancar ninguém.
    state = { firstSeenAt: now.toISOString(), lastSeenAt: now.toISOString() };
    writeState(state);
  }
  const lastSeen = new Date(state.lastSeenAt);
  const clockBack = now.getTime() < lastSeen.getTime() - DAY_MS;
  if (now.getTime() > lastSeen.getTime()) {
    state.lastSeenAt = now.toISOString();
    writeState(state);
  }
  return { state, clockBack };
}

function effectiveLicenseExpiry(
  state: LicenseState,
  payload: LicensePayload
): Date | null {
  const candidates = [
    payload.e ? endOfDay(payload.e) : null,
    parseDate(state.serverLicenseExpiresAt),
  ].filter((d): d is Date => d !== null);
  if (candidates.length === 0) return null;
  return new Date(Math.min(...candidates.map((d) => d.getTime())));
}

function computeStatus(
  state: LicenseState,
  now: Date,
  clockBack: boolean
): LicenseStatus {
  const lastOnlineCheckAt = state.onlineLastOkAt ?? null;

  if (state.key) {
    const parsed = parseLicenseKey(state.key);
    if (parsed.ok) {
      const payload = parsed.payload;
      if (clockBack) {
        return {
          kind: "expired",
          reason: "clock",
          payload,
          message:
            "O relógio do computador parece ter voltado no tempo. Corrija a data e hora do sistema ou ative uma chave de licença.",
          lastOnlineCheckAt,
        };
      }
      // Recusa do servidor bloqueia mesmo dentro da validade local.
      if (blockApplies(state.onlineBlock, state.key, payload)) {
        return {
          kind: "expired",
          reason: "online_block",
          payload,
          message: state.onlineBlock.message,
          onlineReason: state.onlineBlock.reason,
          lastOnlineCheckAt,
        };
      }
      const expiresAt = effectiveLicenseExpiry(state, payload);
      if (expiresAt && now > expiresAt) {
        return {
          kind: "expired",
          reason: "license",
          payload,
          message: `A licença de ${payload.n} venceu em ${formatDateBr(expiresAt)}. Cole uma chave nova para continuar usando.`,
          lastOnlineCheckAt,
        };
      }
      // Folga offline: até 15 dias após a última conferência bem-sucedida
      // (e nunca além da validade da chave, conferida acima).
      let graceBase = parseDate(state.onlineLastOkAt);
      if (!graceBase) {
        graceBase = parseDate(state.onlineGraceBaseAt);
        if (!graceBase) {
          // Chave gravada antes da validação online, ainda sem conferência:
          // a base inicial da folga é a ativação (ou a primeira abertura).
          // Se essa base já tiver mais de 15 dias, a folga começa na
          // primeira abertura desta versão — ninguém é trancado de
          // surpresa ao atualizar o programa estando offline.
          graceBase =
            parseDate(state.activatedAt) ?? parseDate(state.firstSeenAt) ?? now;
          if (graceBase.getTime() + OFFLINE_GRACE_MS <= now.getTime()) {
            graceBase = now;
          }
          state.onlineGraceBaseAt = graceBase.toISOString();
          writeState(state);
        }
      }
      if (now.getTime() > graceBase.getTime() + OFFLINE_GRACE_MS) {
        return {
          kind: "expired",
          reason: "offline",
          payload,
          message:
            "Faz mais de 15 dias que a licença não é conferida pela internet. Conecte este computador à internet e abra o programa novamente — ou cole a mesma chave abaixo — para liberar o uso.",
          lastOnlineCheckAt,
        };
      }
      return { kind: "active", payload, expiresAt, lastOnlineCheckAt };
    }
  }

  if (clockBack) {
    return {
      kind: "expired",
      reason: "clock",
      message:
        "O relógio do computador parece ter voltado no tempo. Corrija a data e hora do sistema ou ative uma chave de licença.",
      lastOnlineCheckAt: state.trialLastOkAt ?? lastOnlineCheckAt,
    };
  }
  const localTrialEnd = new Date(state.firstSeenAt);
  localTrialEnd.setDate(localTrialEnd.getDate() + TRIAL_DAYS);
  // O fim do teste vindo do servidor manda (mesmo se o arquivo local foi
  // apagado e o servidor devolve um fim antigo/vencido).
  const trialEnd = parseDate(state.serverTrialExpiresAt) ?? localTrialEnd;
  if (state.serverTrialExpired || now > trialEnd) {
    return {
      kind: "expired",
      reason: "trial",
      message:
        "O período de teste de 15 dias terminou. Cole sua chave de licença para continuar usando.",
      lastOnlineCheckAt: state.trialLastOkAt ?? lastOnlineCheckAt,
    };
  }
  const daysLeft = Math.min(
    TRIAL_DAYS,
    Math.max(1, Math.ceil((trialEnd.getTime() - now.getTime()) / DAY_MS))
  );
  return {
    kind: "trial",
    daysLeft,
    expiresAt: trialEnd,
    lastOnlineCheckAt: state.trialLastOkAt ?? lastOnlineCheckAt,
  };
}

export function getLicenseStatus(now = new Date()): LicenseStatus {
  const { state, clockBack } = loadState(now);
  return computeStatus(state, now, clockBack);
}

// ---- Reconferência online ---------------------------------------------------
// Chamar (com await) antes de decidir nas telas: layout do app, ativação e
// configurações. Só vai à rede quando é devido (última conferência com
// mais de 1 dia, nunca conferido, bloqueio online ou teste vencido com
// registro no servidor) e no máximo uma tentativa automática a cada
// 15 min quando a anterior falhou/foi recusada. Nunca lança: falha de
// rede vira status calculado pelo cache/folga offline.
let onlineCheckInFlight: Promise<LicenseStatus> | null = null;

export function ensureLicenseOnlineCheck(now = new Date()): Promise<LicenseStatus> {
  if (onlineCheckInFlight) return onlineCheckInFlight;
  const promise = doEnsureLicenseOnlineCheck(now).finally(() => {
    if (onlineCheckInFlight === promise) onlineCheckInFlight = null;
  });
  onlineCheckInFlight = promise;
  return promise;
}

async function doEnsureLicenseOnlineCheck(now: Date): Promise<LicenseStatus> {
  try {
    const { state, clockBack } = loadState(now);
    if (clockBack) return computeStatus(state, now, clockBack);

    const parsed = state.key ? parseLicenseKey(state.key) : null;
    if (state.key && parsed?.ok) {
      const payload = parsed.payload;
      const expiresAt = effectiveLicenseExpiry(state, payload);
      // Chave vencida localmente: só uma chave nova resolve, sem rede.
      if (expiresAt && now > expiresAt) return computeStatus(state, now, false);

      const lastOk = parseDate(state.onlineLastOkAt);
      const lastAttempt = parseDate(state.onlineLastAttemptAt);
      const due =
        !lastOk ||
        now.getTime() - lastOk.getTime() > ONLINE_RECHECK_AFTER_MS ||
        blockApplies(state.onlineBlock, state.key, payload);
      if (!due) return computeStatus(state, now, false);
      if (
        lastAttempt &&
        now.getTime() - lastAttempt.getTime() < ONLINE_ATTEMPT_THROTTLE_MS &&
        (!lastOk || lastAttempt.getTime() > lastOk.getTime())
      ) {
        return computeStatus(state, now, false);
      }

      const keyAtStart = state.key;
      const result = await callLicenseApi(validateBody(keyAtStart));
      const fresh = readState() ?? state;
      // A chave mudou durante a chamada (ativação simultânea): o resultado
      // é da chave antiga, não aplica na nova.
      if (fresh.key !== keyAtStart) return getLicenseStatus(now);
      fresh.onlineLastAttemptAt = now.toISOString();
      if (result.kind === "ok") {
        const serverExpiry =
          typeof result.data.expires_at === "string"
            ? parseDate(result.data.expires_at)
            : null;
        if (serverExpiry && serverExpiry.getTime() < now.getTime()) {
          fresh.onlineBlock = {
            reason: "expired",
            message: reasonMessage("expired"),
            at: now.toISOString(),
            keyId: payload.id ?? null,
            keyFingerprint: keyFingerprint(keyAtStart),
          };
        } else {
          fresh.onlineBlock = null;
          fresh.onlineLastOkAt = now.toISOString();
          fresh.onlineGraceBaseAt = undefined;
          if ("expires_at" in result.data) {
            fresh.serverLicenseExpiresAt =
              typeof result.data.expires_at === "string"
                ? result.data.expires_at
                : null;
          }
        }
      } else if (result.kind === "refused") {
        fresh.onlineBlock = {
          reason: result.reason,
          message: reasonMessage(result.reason),
          at: now.toISOString(),
          keyId: payload.id ?? null,
          keyFingerprint: keyFingerprint(keyAtStart),
        };
      }
      // "unavailable": só registra a tentativa; a folga offline decide.
      writeState(fresh);
      return getLicenseStatus(now);
    }

    // Sem chave válida: período de teste registrado no servidor.
    const localTrialEnd = new Date(state.firstSeenAt);
    localTrialEnd.setDate(localTrialEnd.getDate() + TRIAL_DAYS);
    const serverTrialEnd = parseDate(state.serverTrialExpiresAt);
    if (!serverTrialEnd && now > localTrialEnd) {
      // Teste local já vencido e nunca registrado: registrar agora
      // começaria um teste novo no servidor e estenderia o período.
      // Não registra — só uma chave de licença libera.
      return computeStatus(state, now, false);
    }
    const lastOk = parseDate(state.trialLastOkAt);
    const lastAttempt = parseDate(state.trialLastAttemptAt);
    const effectiveEnd = serverTrialEnd ?? localTrialEnd;
    const due =
      !serverTrialEnd ||
      !lastOk ||
      now.getTime() - lastOk.getTime() > ONLINE_RECHECK_AFTER_MS ||
      state.serverTrialExpired === true ||
      now > effectiveEnd;
    if (!due) return computeStatus(state, now, false);
    if (
      lastAttempt &&
      now.getTime() - lastAttempt.getTime() < ONLINE_ATTEMPT_THROTTLE_MS &&
      (!lastOk || lastAttempt.getTime() > lastOk.getTime())
    ) {
      return computeStatus(state, now, false);
    }

    const result = await callLicenseApi(trialBody());
    const fresh = readState() ?? state;
    // Ativou uma chave durante a chamada: não mexe mais no teste.
    if (fresh.key && parseLicenseKey(fresh.key).ok) return getLicenseStatus(now);
    fresh.trialLastAttemptAt = now.toISOString();
    if (result.kind === "ok" && typeof result.data.expires_at === "string") {
      const serverEnd = parseDate(result.data.expires_at);
      if (serverEnd) {
        fresh.serverTrialExpiresAt = result.data.expires_at;
        if (typeof result.data.started_at === "string") {
          fresh.serverTrialStartedAt = result.data.started_at;
        }
        fresh.serverTrialExpired = result.data.expired === true;
        fresh.trialLastOkAt = now.toISOString();
      }
    }
    // Recusa/indisponível no teste: vale o cache/local, sem bloquear além
    // do que o fim do teste (servidor ou local) já determina.
    writeState(fresh);
    return getLicenseStatus(now);
  } catch {
    return getLicenseStatus(now);
  }
}

// ---- Ativação ---------------------------------------------------------------
// Assíncrona: valida a assinatura local, confirma no servidor (amarra a
// chave a este PC) e só grava a chave se o servidor aprovar. Colar a mesma
// chave já gravada revalida e limpa um bloqueio anterior (ex.: suporte
// liberou a vaga/revogação).
export async function activateLicense(
  rawKey: string
): Promise<{ ok: true; payload: LicensePayload } | { ok: false; error: string }> {
  const parsed = parseLicenseKey(rawKey);
  if (!parsed.ok) return parsed;
  if (parsed.payload.e && new Date() > endOfDay(parsed.payload.e)) {
    return {
      ok: false,
      error: `Esta chave venceu em ${parsed.payload.e.split("-").reverse().join("/")}. Peça uma chave nova.`,
    };
  }

  const now = new Date();
  const result = await callLicenseApi(validateBody(rawKey));
  if (result.kind === "unavailable") {
    return {
      ok: false,
      error:
        "Para ativar a licença é preciso estar conectado à internet, e não foi possível falar com o servidor de licenças agora. Conecte este computador à internet e tente novamente — a chave não foi gravada.",
    };
  }

  const { state } = loadState(now);
  const sameKey =
    !!state.key && cleanKey(state.key) === cleanKey(rawKey);

  if (result.kind === "refused") {
    // Só registra o bloqueio se for a chave já gravada; recusar uma chave
    // diferente não pode bloquear a licença válida em uso. Dados intactos.
    if (sameKey && state.key) {
      state.onlineLastAttemptAt = now.toISOString();
      state.onlineBlock = {
        reason: result.reason,
        message: reasonMessage(result.reason),
        at: now.toISOString(),
        keyId: parsed.payload.id ?? null,
        keyFingerprint: keyFingerprint(state.key),
      };
      writeState(state);
    }
    return { ok: false, error: reasonMessage(result.reason) };
  }

  const serverExpiry =
    typeof result.data.expires_at === "string"
      ? parseDate(result.data.expires_at)
      : null;
  if (serverExpiry && serverExpiry.getTime() < now.getTime()) {
    if (sameKey && state.key) {
      state.onlineLastAttemptAt = now.toISOString();
      state.onlineBlock = {
        reason: "expired",
        message: reasonMessage("expired"),
        at: now.toISOString(),
        keyId: parsed.payload.id ?? null,
        keyFingerprint: keyFingerprint(state.key),
      };
      writeState(state);
    }
    return { ok: false, error: reasonMessage("expired") };
  }

  state.key = rawKey.trim();
  if (!sameKey || !state.activatedAt) state.activatedAt = now.toISOString();
  state.lastSeenAt = now.toISOString();
  state.onlineLastOkAt = now.toISOString();
  state.onlineLastAttemptAt = now.toISOString();
  state.onlineBlock = null;
  state.onlineGraceBaseAt = undefined;
  if ("expires_at" in result.data) {
    state.serverLicenseExpiresAt =
      typeof result.data.expires_at === "string" ? result.data.expires_at : null;
  }
  writeState(state);
  return { ok: true, payload: parsed.payload };
}

// Licença ativada neste PC (chave + payload), para recursos que precisam
// provar a identidade da loja no servidor (ex.: backup na nuvem). A chave
// nunca é mostrada na tela nem registrada em log.
export function getActivatedLicense(): { key: string; payload: LicensePayload } | null {
  const state = readState();
  if (!state?.key) return null;
  const parsed = parseLicenseKey(state.key);
  if (!parsed.ok) return null;
  return { key: state.key, payload: parsed.payload };
}

// ---- Recuperação de senha do administrador --------------------------------
// A chave de licença é a prova de posse da loja para redefinir a senha do
// admin trancado fora (sem email, sem Supabase Auth: usuários são locais).
// Regras:
// - assinatura Ed25519 precisa ser válida (chave emitida de verdade);
// - se há uma licença ativada neste PC, a chave colada precisa ser a MESMA
//   (chave de outra loja é recusada mesmo com assinatura válida);
// - havendo internet, confirma no servidor de licenças (revogada/outro PC
//   é recusada); sem internet, aceita assinatura válida + mesma chave
//   ativada — a posse física da chave daquela loja já prova o dono;
// - sem licença ativada neste PC (ex.: ainda no teste), exige a confirmação
//   online: assinatura sozinha poderia ser a chave de outra loja;
// - chave vencida da própria loja ainda recupera a senha: recuperar acesso
//   não libera o uso do programa, que continua bloqueado na ativação até
//   renovar a licença.
export async function verifyLicenseForPasswordRecovery(
  rawKey: string
): Promise<
  | { ok: true; payload: LicensePayload; onlineConfirmed: boolean }
  | { ok: false; error: string }
> {
  const parsed = parseLicenseKey(rawKey);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const state = readState();
  const sameAsActivated =
    !!state?.key && cleanKey(state.key) === cleanKey(rawKey);
  if (state?.key && parseLicenseKey(state.key).ok && !sameAsActivated) {
    return {
      ok: false,
      error:
        "Esta não é a chave de licença ativada neste computador. Cole a chave da sua loja — a mesma usada na ativação.",
    };
  }

  const result = await callLicenseApi(validateBody(rawKey));
  if (result.kind === "refused") {
    // Licença vencida da própria loja: recupera a senha mesmo assim (o
    // programa continua pedindo renovação na tela de ativação).
    if (result.reason === "expired" && sameAsActivated) {
      return { ok: true, payload: parsed.payload, onlineConfirmed: true };
    }
    return { ok: false, error: reasonMessage(result.reason) };
  }
  if (result.kind === "unavailable") {
    if (sameAsActivated) {
      return { ok: true, payload: parsed.payload, onlineConfirmed: false };
    }
    return {
      ok: false,
      error:
        "Não foi possível falar com o servidor de licenças para confirmar a chave. Conecte este computador à internet e tente novamente.",
    };
  }
  return { ok: true, payload: parsed.payload, onlineConfirmed: true };
}
