"use server";

import fs from "fs";
import { revalidatePath } from "next/cache";
import { currentUser, formStr, requireFinance } from "./helpers";
import { activateLicense } from "@/lib/license";
import {
  createBackupNow,
  requestRestore,
  writeBackupConfig,
} from "@/lib/backup";
import { prisma } from "@/lib/prisma";
import {
  listCloudBackups,
  restoreCloudBackup,
  uploadCloudBackupNow,
  writeCloudBackupConfig,
  type CloudBackupItem,
} from "@/lib/cloud-backup";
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
  await requireFinance();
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
  await requireFinance();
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
  await requireFinance();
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
  await requireFinance();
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
  await requireFinance();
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

// ---- Backup na nuvem (Fase A) ---------------------------------------------
export async function cloudBackupNowAction(): Promise<ActionState> {
  await requireFinance();
  try {
    const info = await uploadCloudBackupNow();
    revalidatePath("/configuracoes");
    return {
      ok: true,
      message: `Backup enviado para a nuvem: ${info.name} (${Math.max(
        1,
        Math.round(info.size / 1024)
      ).toLocaleString("pt-BR")} KB, criptografado).`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    try {
      writeCloudBackupConfig({ lastError: msg });
    } catch {
      /* ignore */
    }
    return { error: msg };
  }
}

export async function saveCloudBackupToggleAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const enabled = formData.get("enabled") === "on";
  writeCloudBackupConfig({ enabled });
  revalidatePath("/configuracoes");
  return {
    ok: true,
    message: enabled
      ? "Backup na nuvem ativado: uma cópia criptografada sobe todo dia ao abrir o programa."
      : "Backup na nuvem desativado. O backup local continua normalmente.",
  };
}

export async function listCloudBackupsAction(): Promise<
  { ok: true; backups: CloudBackupItem[] } | { ok: false; error: string }
> {
  await requireFinance();
  try {
    return { ok: true, backups: await listCloudBackups() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function restoreCloudBackupAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const name = formStr(formData, "name");
  try {
    const { message } = await restoreCloudBackup(name);
    return { ok: true, message };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// ---- Horário de funcionamento ----------------------------------------------
export async function saveBusinessHoursAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const { parseBusinessHours } = await import("@/lib/business-hours");
  const raw = formStr(formData, "businessHours");
  if (raw && !parseBusinessHours(raw)) {
    return { error: "Horários inválidos. Confira abertura e fechamento de cada dia." };
  }
  await prisma.settings.upsert({
    where: { id: "main" },
    update: { businessHours: raw },
    create: { id: "main", businessHours: raw },
  });
  revalidatePath("/configuracoes");
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: raw
      ? "Horário de funcionamento salvo. O selo do topo e a página do cliente já usam ele."
      : "Horário de funcionamento apagado.",
  };
}

// ---- Logo da loja (cabeçalho dos impressos) --------------------------------
// Guardada como data URL no banco: sobrevive a backup local, backup na
// nuvem e restauração, sem arquivo solto para perder.
const SHOP_LOGO_MAX = 512 * 1024;

export async function saveShopLogoAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0)
    return { error: "Escolha um arquivo de imagem (PNG ou JPG)." };
  if (file.size > SHOP_LOGO_MAX)
    return {
      error: `Imagem muito grande (${Math.round(file.size / 1024)} KB). O limite é 512 KB — reduza a logo e tente de novo.`,
    };
  const bytes = Buffer.from(await file.arrayBuffer());
  const isPng =
    bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!isPng && !isJpeg)
    return { error: "Formato não aceito. Envie a logo em PNG ou JPG." };
  const dataUrl = `data:image/${isPng ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
  await prisma.settings.upsert({
    where: { id: "main" },
    update: { shopLogo: dataUrl },
    create: { id: "main", shopLogo: dataUrl },
  });
  revalidatePath("/configuracoes");
  return { ok: true, message: "Logo salva. Ela já sai no cabeçalho da OS, do orçamento e da nota." };
}

export async function removeShopLogoAction(
  _prev: ActionState,
  _formData: FormData
): Promise<ActionState> {
  await requireFinance();
  await prisma.settings.updateMany({ where: { id: "main" }, data: { shopLogo: "" } });
  revalidatePath("/configuracoes");
  return { ok: true, message: "Logo removida. Os impressos voltam a sair só com o nome da loja." };
}
