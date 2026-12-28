import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  dataDir,
  deviceHash,
  deviceLabel,
  getActivatedLicense,
  hasCompletoPlan,
  PLAN_LOCKED_MESSAGE,
} from "./license";
import { prisma } from "./prisma";
import { backupDir, isValidBackupFile, requestRestore } from "./backup";
import { writePrivateFileSync } from "./secure-file";

// Backup na nuvem (Fase A do desenho em
// ~/workspace/proactivity/assistec-nuvem/arquitetura-nuvem-supabase.md).
//
// Como funciona:
// - O banco local é copiado (VACUUM INTO), as FOTOS das OS são removidas
//   da cópia (foto fica só no PC da loja — decisão do Robert, 2026-12-20,
//   para não inflar o custo da nuvem) e o resultado é criptografado NESTE
//   computador (AES-256-GCM) antes de subir. O servidor só guarda o
//   arquivo cifrado: nem o dono do Assistec lê o backup da loja.
// - A chave de criptografia é derivada da chave de licença da loja
//   (HKDF-SHA256). Quem tem a chave de licença — a própria loja — consegue
//   restaurar num PC novo; sem ela, o arquivo na nuvem é ilegível.
// - A identidade da loja é provada no servidor pela assinatura da licença
//   (mesmo padrão da validação online): a Edge Function `cloud-backup`
//   confere a chave, confirma no servidor de licenças que ela está ativa
//   neste aparelho e só então libera URL assinada de envio/download da
//   pasta daquela loja. Nenhuma chave secreta (service_role) vai no
//   programa — só a publishable do projeto Assistec-Nuvem.
// - Retenção: últimos 14 backups na nuvem (a função apaga os antigos).

// Projeto Supabase separado dos dados das lojas (Assistec-Nuvem).
// Projeto criado em 2026-12-20 (ref pvceewmmhnsjebdjfwlj); bucket privado
// `backups` + Edge Function `cloud-backup` publicados no mesmo dia.
// Variáveis de ambiente permitem testar antes.
const CLOUD_API_URL_DEFAULT =
  "https://pvceewmmhnsjebdjfwlj.supabase.co/functions/v1/cloud-backup";
const CLOUD_API_PUBLISHABLE_KEY = "sb_publishable_I2uc4AdUyO7bVaYrk2oEow_Szew8MVn";

const MAGIC = Buffer.from("ASTCB1", "utf8"); // formato do arquivo cifrado
const KEEP = 14;
const UPLOAD_TIMEOUT_MS = 120_000;
const API_TIMEOUT_MS = 30_000;

export type CloudBackupConfig = {
  enabled?: boolean;
  lastUploadAt?: string;
  lastError?: string;
  lastSize?: number;
};

export type CloudBackupItem = {
  name: string;
  size: number;
  createdAt: string;
};

function configPath() {
  return path.join(dataDir(), "cloud-backup-config.json");
}

export function readCloudBackupConfig(): CloudBackupConfig {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8")) as CloudBackupConfig;
  } catch {
    return {};
  }
}

export function writeCloudBackupConfig(patch: CloudBackupConfig) {
  const next = { ...readCloudBackupConfig(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  writePrivateFileSync(configPath(), JSON.stringify(next, null, 2));
  return next;
}

function cloudApiUrl() {
  return process.env.ASSISTEC_CLOUD_API_URL?.trim() || CLOUD_API_URL_DEFAULT;
}

function cloudPublishableKey() {
  return process.env.ASSISTEC_CLOUD_API_KEY?.trim() || CLOUD_API_PUBLISHABLE_KEY;
}

export function isCloudConfigured() {
  return Boolean(cloudApiUrl() && cloudPublishableKey());
}

export function cloudBackupStatus() {
  const cfg = readCloudBackupConfig();
  const license = getActivatedLicense();
  return {
    configured: isCloudConfigured(),
    enabled: cfg.enabled !== false,
    hasLicense: Boolean(license),
    planLocked: Boolean(license) && !hasCompletoPlan(),
    lastUploadAt: cfg.lastUploadAt ?? null,
    lastError: cfg.lastError || null,
    lastSize: cfg.lastSize ?? null,
    keep: KEEP,
  };
}

// ---- Criptografia ---------------------------------------------------------
function canonicalKey(rawKey: string) {
  const body = rawKey
    .toUpperCase()
    .replace(/^\s*AST1-?/, "")
    .replace(/[^A-Z2-7]/g, "");
  return `AST1-${body}`;
}

function encryptionKey(rawKey: string, licenseId: string | undefined) {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(canonicalKey(rawKey), "utf8"),
      Buffer.from("assistec-cloud-backup-v1", "utf8"),
      Buffer.from(licenseId || "sem-id", "utf8"),
      32
    )
  );
}

export function encryptBackup(plain: Buffer, rawKey: string, licenseId?: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(rawKey, licenseId), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decryptBackup(blob: Buffer, rawKey: string, licenseId?: string) {
  if (blob.length < MAGIC.length + 12 + 16 || !blob.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Arquivo de backup na nuvem inválido ou corrompido.");
  }
  const iv = blob.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = blob.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const body = blob.subarray(MAGIC.length + 28);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(rawKey, licenseId),
    iv
  );
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new Error(
      "Não foi possível abrir o backup da nuvem. Ele foi feito com outra chave de licença ou o arquivo está corrompido."
    );
  }
}

// ---- Cópia do banco sem as fotos -------------------------------------------
function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function buildCloudPayload(): Promise<{ name: string; blob: Buffer; plainSize: number }> {
  const license = getActivatedLicense();
  if (!license) {
    throw new Error(
      "O backup na nuvem precisa de uma licença ativa. Ative sua chave em Configurações → Licença."
    );
  }
  const tmpDir = path.join(dataDir(), "cloud-tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const name = `assistec-backup-${stamp()}.db`;
  const copyPath = path.join(tmpDir, name);
  const strippedPath = path.join(tmpDir, `sem-fotos-${name}`);
  const esc = (p: string) => p.replace(/'/g, "''");
  try {
    await prisma.$executeRawUnsafe(`VACUUM INTO '${esc(copyPath)}'`);
    // Remove as fotos da cópia (elas ficam só no PC) e compacta de novo,
    // para o arquivo que sobe não carregar os bytes das imagens.
    await prisma.$executeRawUnsafe(`ATTACH DATABASE '${esc(copyPath)}' AS cloud_copy`);
    try {
      await prisma.$executeRawUnsafe(`DELETE FROM cloud_copy."WorkOrderPhoto"`);
      await prisma.$executeRawUnsafe(`VACUUM cloud_copy INTO '${esc(strippedPath)}'`);
    } finally {
      await prisma.$executeRawUnsafe(`DETACH DATABASE cloud_copy`);
    }
    const plain = fs.readFileSync(strippedPath);
    if (!plain.subarray(0, 16).toString("utf8").startsWith("SQLite format 3")) {
      throw new Error("A cópia do banco gerada não é válida.");
    }
    return {
      name: `${name}.enc`,
      blob: encryptBackup(plain, license.key, license.payload.id),
      plainSize: plain.length,
    };
  } finally {
    for (const f of [copyPath, strippedPath]) {
      try {
        fs.unlinkSync(f);
      } catch {
        /* temporário já removido */
      }
    }
  }
}

// ---- Chamada à Edge Function ------------------------------------------------
type CloudApiResult = Record<string, unknown>;

async function callCloudApi(body: Record<string, unknown>): Promise<CloudApiResult> {
  if (!isCloudConfigured()) {
    throw new Error(
      "A nuvem do Assistec ainda não foi configurada neste programa. O backup local continua funcionando normalmente."
    );
  }
  const license = getActivatedLicense();
  if (!license) {
    throw new Error(
      "O backup na nuvem precisa de uma licença ativa. Ative sua chave em Configurações → Licença."
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(cloudApiUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cloudPublishableKey(),
      },
      body: JSON.stringify({
        ...body,
        key: license.key,
        device_hash: deviceHash(),
        device_label: deviceLabel(),
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as CloudApiResult | null;
    if (!data) throw new Error("Resposta inválida do servidor da nuvem.");
    if (data.ok !== true) {
      throw new Error(friendlyCloudError(String(data.reason || ""), res.status));
    }
    return data;
  } catch (e) {
    if (e instanceof Error && /licença|nuvem|backup/i.test(e.message)) throw e;
    throw new Error(
      "Sem conexão com a nuvem agora. Confira a internet deste computador e tente novamente — o backup local não é afetado."
    );
  } finally {
    clearTimeout(timer);
  }
}

function friendlyCloudError(reason: string, status: number): string {
  switch (reason) {
    case "invalid_key":
    case "not_found":
      return "A licença deste computador não foi reconhecida pelo servidor. Confira a chave em Configurações → Licença.";
    case "device_limit":
      return "Esta chave está ativada em outro computador. O backup na nuvem só funciona no computador ativado.";
    case "revoked":
    case "expired":
      return "A licença está vencida ou revogada, então a nuvem não aceitou o backup. Regularize a licença para voltar a usar.";
    case "invalid_device":
      return "Não foi possível identificar este computador para a nuvem. Feche e abra o programa e tente novamente.";
    default:
      return status >= 500
        ? "O servidor da nuvem falhou agora. Tente novamente em alguns minutos — o backup local não é afetado."
        : "A nuvem recusou a operação. Tente novamente; se continuar, fale com o suporte.";
  }
}

// ---- Operações ---------------------------------------------------------------
export async function uploadCloudBackupNow(): Promise<{ name: string; size: number }> {
  if (!hasCompletoPlan()) throw new Error(PLAN_LOCKED_MESSAGE);
  const { name, blob } = await buildCloudPayload();
  const prepared = await callCloudApi({ action: "prepare-upload", name, size: blob.length });
  const uploadUrl = String(prepared.upload_url || "");
  if (!uploadUrl) throw new Error("O servidor da nuvem não liberou o envio do backup.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(blob),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error("O envio do backup para a nuvem falhou no meio. Tente novamente.");
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes("envio do backup")) throw e;
    throw new Error(
      "Sem conexão com a nuvem durante o envio. Confira a internet e tente novamente — o backup local não é afetado."
    );
  } finally {
    clearTimeout(timer);
  }

  await callCloudApi({ action: "confirm-upload", name, size: blob.length, keep: KEEP });
  writeCloudBackupConfig({
    lastUploadAt: new Date().toISOString(),
    lastError: "",
    lastSize: blob.length,
  });
  return { name, size: blob.length };
}

export async function listCloudBackups(): Promise<CloudBackupItem[]> {
  const data = await callCloudApi({ action: "list" });
  const items = Array.isArray(data.backups) ? data.backups : [];
  return items
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object")
    .map((b) => ({
      name: String(b.name || ""),
      size: Number(b.size) || 0,
      createdAt: String(b.created_at || ""),
    }))
    .filter((b) => b.name.endsWith(".db.enc"));
}

// Baixa, descriptografa e registra a restauração pelo mesmo caminho do
// backup local (o processo principal troca o banco com o servidor parado
// e guarda cópia de segurança do banco atual antes — ver desktop/main.js).
export async function restoreCloudBackup(name: string): Promise<{ message: string }> {
  if (!/^assistec-backup-\d{8}-\d{6}\.db\.enc$/.test(name)) {
    throw new Error("Backup da nuvem inválido.");
  }
  const license = getActivatedLicense();
  if (!license) {
    throw new Error(
      "Para restaurar da nuvem é preciso ativar a mesma chave de licença usada no backup."
    );
  }
  const data = await callCloudApi({ action: "download-url", name });
  const url = String(data.download_url || "");
  if (!url) throw new Error("O servidor da nuvem não liberou o download do backup.");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("O download do backup da nuvem falhou. Tente novamente.");
  const blob = Buffer.from(await res.arrayBuffer());
  const plain = decryptBackup(blob, license.key, license.payload.id);

  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const localName = name.replace(/\.enc$/, "");
  const target = path.join(dir, localName);
  fs.writeFileSync(target, plain);
  if (!isValidBackupFile(target)) {
    try {
      fs.unlinkSync(target);
    } catch {
      /* ignore */
    }
    throw new Error("O backup baixado da nuvem não é um banco válido do Assistec System.");
  }
  try {
    // requestRestore confere integridade + tabelas antes de aceitar:
    // backup da nuvem danificado não substitui o banco da loja.
    requestRestore(target);
  } catch (error) {
    try {
      fs.unlinkSync(target);
    } catch {
      /* ignore */
    }
    throw error;
  }
  return {
    message:
      "Backup da nuvem baixado. O programa vai reiniciar e restaurar os dados (as fotos das OS não fazem parte do backup na nuvem).",
  };
}

// Envio automático diário: chamado ao abrir telas do programa, sem travar
// a navegação. Só tenta uma vez por dia (e no máximo a cada hora se
// falhar); qualquer erro fica registrado para a tela de Configurações.
let scheduledInFlight = false;
let lastScheduledAttempt = 0;

export function maybeScheduledCloudBackup() {
  if (scheduledInFlight || !isCloudConfigured()) return;
  const cfg = readCloudBackupConfig();
  if (cfg.enabled === false) return;
  if (!getActivatedLicense() || !hasCompletoPlan()) return;
  const now = Date.now();
  const last = cfg.lastUploadAt ? new Date(cfg.lastUploadAt).getTime() : 0;
  if (now - last < 20 * 60 * 60 * 1000) return;
  if (now - lastScheduledAttempt < 60 * 60 * 1000) return;
  lastScheduledAttempt = now;
  scheduledInFlight = true;
  uploadCloudBackupNow()
    .catch((e) => {
      try {
        writeCloudBackupConfig({
          lastError: e instanceof Error ? e.message : String(e),
        });
      } catch {
        /* nunca quebra o programa por causa do backup na nuvem */
      }
    })
    .finally(() => {
      scheduledInFlight = false;
    });
}
