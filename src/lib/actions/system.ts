"use server";

import fs from "fs";
import { revalidatePath } from "next/cache";
import { currentUser, formStr } from "./helpers";
import { activateLicense } from "@/lib/license";
import {
  createBackupNow,
  requestRestore,
  writeBackupConfig,
} from "@/lib/backup";
import { prisma } from "@/lib/prisma";
import {
  EMAIL_PRESETS,
  friendlyEmailError,
  isValidEmail,
  readEmailConfig,
  sendTestEmail,
  writeEmailConfig,
  type EmailConfig,
  type EmailPreset,
} from "@/lib/email";

export type ActionState = { ok?: boolean; error?: string; message?: string };

export async function activateLicenseAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const key = formStr(formData, "key");
  if (!key) return { error: "Cole a chave de licença." };
  const result = await activateLicense(key);
  if (!result.ok) return { error: result.error };
  revalidatePath("/configuracoes");
  return {
    ok: true,
    message: result.payload.e
      ? `Licença ativada para ${result.payload.n}, válida até ${result.payload.e
          .split("-")
          .reverse()
          .join("/")}.`
      : `Licença vitalícia ativada para ${result.payload.n}.`,
  };
}

export async function backupNowAction(): Promise<ActionState> {
  await currentUser();
  try {
    const info = await createBackupNow();
    revalidatePath("/configuracoes");
    return { ok: true, message: `Backup criado: ${info.name}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    try {
      writeBackupConfig({ lastError: msg });
    } catch {
      /* ignore */
    }
    return { error: `Não foi possível fazer o backup: ${msg}` };
  }
}

export async function saveBackupDirAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const dir = formStr(formData, "dir");
  try {
    if (dir) fs.mkdirSync(dir, { recursive: true });
    writeBackupConfig({ dir });
    revalidatePath("/configuracoes");
    return { ok: true, message: dir ? `Pasta de backup: ${dir}` : "Pasta padrão restaurada." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: `Pasta inválida ou sem permissão: ${msg}` };
  }
}

export async function requestRestoreAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const target = formStr(formData, "path");
  try {
    requestRestore(target);
    return {
      ok: true,
      message: "Restauração registrada. O programa vai reiniciar e trocar o banco.",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: msg };
  }
}

export async function markNotifiedAction(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  if (!id) return;
  await prisma.workOrder.update({
    where: { id },
    data: { notifiedAt: new Date() },
  });
  revalidatePath("/painel");
  revalidatePath(`/os/${id}`);
}

// Monta a configuração de email a partir do formulário. Senha em branco
// mantém a senha já salva (ela nunca volta para a tela).
function emailConfigFromForm(formData: FormData): EmailConfig {
  const saved = readEmailConfig();
  const presetRaw = formStr(formData, "preset");
  const preset: EmailPreset =
    presetRaw === "outlook" || presetRaw === "personalizado"
      ? presetRaw
      : "gmail";
  const base =
    preset === "personalizado"
      ? {
          host: formStr(formData, "host"),
          port: Number(formStr(formData, "port")) || 587,
          secure: formData.get("secure") === "on",
        }
      : EMAIL_PRESETS[preset];
  const pass = formStr(formData, "pass");
  return {
    enabled: formData.get("enabled") === "on",
    preset,
    host: base.host.trim(),
    port: base.port,
    secure: base.secure,
    from: formStr(formData, "from").trim(),
    user: formStr(formData, "user").trim(),
    pass: pass || saved.pass,
  };
}

function validateEmailConfig(cfg: EmailConfig): string | null {
  if (!cfg.enabled) return null;
  if (!isValidEmail(cfg.from))
    return "Informe um email remetente válido para ativar os avisos.";
  if (!cfg.host) return "Informe o servidor SMTP (host).";
  if (!cfg.port || cfg.port < 1 || cfg.port > 65535)
    return "Informe uma porta SMTP válida.";
  if (!cfg.user) return "Informe o usuário do email (geralmente o próprio endereço).";
  if (!cfg.pass)
    return "Informe a senha do email. No Gmail e no Outlook, use uma senha de app.";
  return null;
}

export async function saveEmailConfigAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const cfg = emailConfigFromForm(formData);
  const error = validateEmailConfig(cfg);
  if (error) return { error };
  writeEmailConfig(cfg);
  revalidatePath("/configuracoes");
  revalidatePath("/painel");
  return {
    ok: true,
    message: cfg.enabled
      ? "Avisos por email ativados. Quando uma OS ficar pronta, o cliente recebe o email automaticamente."
      : "Configuração de email salva (avisos desativados).",
  };
}

export async function sendTestEmailAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const cfg = emailConfigFromForm(formData);
  if (!isValidEmail(cfg.from))
    return { error: "Informe um email remetente válido para enviar o teste." };
  if (!cfg.host || !cfg.user || !cfg.pass)
    return {
      error:
        "Preencha servidor, usuário e senha antes de enviar o teste. No Gmail e no Outlook, use uma senha de app.",
    };
  try {
    await sendTestEmail(cfg, cfg.from);
    return {
      ok: true,
      message: `Email de teste enviado para ${cfg.from}. Confira a caixa de entrada (e o spam).`,
    };
  } catch (e) {
    return { error: friendlyEmailError(e) };
  }
}
