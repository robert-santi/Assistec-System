"use server";

import fs from "fs";
import { revalidatePath } from "next/cache";
import { currentUser, formStr, requireAdmin, requireFinance } from "./helpers";
import { activateLicense, getActivatedLicense } from "@/lib/license";
import { getSession } from "@/lib/auth";
import { detectImageMime } from "@/lib/image-mime";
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
import {
  deactivateAppEmployee,
  isValidOwnerEmail,
  normalizeOwnerEmail,
  registerOwnerPanelAccount,
  revokeOwnerPanelSessions,
} from "@/lib/owner-account";

export type ActionState = { ok?: boolean; error?: string; message?: string };

// Erro técnico cru (caminho, código do sistema, SQL) não vai para a
// tela: fica no log e o usuário vê uma mensagem clara. Mensagens já
// escritas em pt-BR pelas libs de backup/nuvem passam como estão.
function friendlySystemError(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : String(e);
  console.error("system action:", e);
  if (
    msg.length > 240 ||
    /prisma|sqlite|ENOENT|EACCES|EPERM|ENOSPC|node_modules|DATABASE_URL|AUTH_SECRET|\bat \w+ \(/i.test(msg)
  ) {
    return fallback;
  }
  return msg;
}

// Limite simples de tentativas de ativação (em memória): colar chave
// errada algumas vezes é normal; martelar a tela, não.
const activationAttempts: number[] = [];

export async function activateLicenseAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const key = formStr(formData, "key");
  if (!key) return { error: "Cole a chave de licença." };
  const now = Date.now();
  while (activationAttempts.length && activationAttempts[0] < now - 10 * 60_000) {
    activationAttempts.shift();
  }
  if (activationAttempts.length >= 20) {
    return {
      error: "Muitas tentativas de ativação. Aguarde alguns minutos e tente novamente.",
    };
  }
  activationAttempts.push(now);
  // Trocar a licença de uma loja em uso exige administrador logado:
  // sem isso, qualquer pessoa no PC sobrescrevia a licença e ainda
  // encadeava com a recuperação de senha do admin. Sem login, só na
  // instalação inicial (nenhum usuário criado e nenhuma licença
  // ativada ainda) — ex.: teste venceu antes do primeiro acesso.
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    const userCount = await prisma.user.count();
    const initialSetup = userCount === 0 && !getActivatedLicense();
    if (!initialSetup) {
      return {
        error: session
          ? "Só o administrador pode ativar ou trocar a licença. Entre com o usuário administrador e tente novamente."
          : "Para ativar a licença, entre primeiro com o usuário administrador (botão 'Entrar no programa') e depois cole a chave aqui ou nas Configurações.",
      };
    }
  }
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
    return {
      error: friendlySystemError(
        e,
        "Não foi possível fazer o backup agora. Confira a pasta de backup e o espaço em disco e tente novamente."
      ),
    };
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
    return {
      error: friendlySystemError(
        e,
        "Pasta inválida ou sem permissão. Confira o caminho e tente novamente."
      ),
    };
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
    return {
      error: friendlySystemError(e, "Não foi possível registrar a restauração. Tente novamente."),
    };
  }
}

export async function markNotifiedAction(formData: FormData) {
  const user = await currentUser();
  const id = formStr(formData, "id");
  if (!id) return;
  await prisma.workOrder.update({
    where: { id },
    data: { notifiedAt: new Date() },
  });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: id,
      userId: user.id,
      type: "AVISO",
      message: "Cliente avisado de que o aparelho está pronto.",
    },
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
  // Senha de app do Gmail vem em 4 blocos de 4 letras com espaços:
  // aceita colar do jeito que o Google mostra e guarda sem espaços.
  const passRaw = formStr(formData, "pass");
  const pass = preset === "gmail" ? passRaw.replace(/\s+/g, "") : passRaw;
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

function gmailAppPasswordError(formData: FormData, cfg: EmailConfig): string | null {
  const typed = formStr(formData, "pass").replace(/\s+/g, "");
  if (cfg.preset === "gmail" && typed && !/^[a-zA-Z]{16}$/.test(typed)) {
    return "A senha de app do Gmail tem 16 letras. Confira se copiou a senha de app inteira (não é a senha normal da conta) — o passo a passo está aqui na tela.";
  }
  return null;
}

export async function saveEmailConfigAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const cfg = emailConfigFromForm(formData);
  const gmailError = gmailAppPasswordError(formData, cfg);
  if (gmailError) return { error: gmailError };
  const error = validateEmailConfig(cfg);
  if (error) return { error };
  writeEmailConfig(cfg);
  revalidatePath("/configuracoes");
  revalidatePath("/painel");
  return {
    ok: true,
    message: cfg.enabled
      ? "Avisos por email ativados: link de acompanhamento ao entrar na bancada (Completo) e aviso quando a OS ficar pronta."
      : "Configuração de email salva (avisos desativados).",
  };
}

export async function sendTestEmailAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireFinance();
  const cfg = emailConfigFromForm(formData);
  const gmailError = gmailAppPasswordError(formData, cfg);
  if (gmailError) return { error: gmailError };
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
    return {
      error: friendlySystemError(
        e,
        "Não foi possível enviar o backup para a nuvem agora. Confira a internet e tente novamente."
      ),
    };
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
    return {
      ok: false,
      error: friendlySystemError(
        e,
        "Não foi possível listar os backups da nuvem agora. Confira a internet e tente novamente."
      ),
    };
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
    return {
      error: friendlySystemError(
        e,
        "Não foi possível baixar o backup da nuvem agora. Confira a internet e tente novamente."
      ),
    };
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
  const mime = detectImageMime(bytes);
  if (mime !== "image/png" && mime !== "image/jpeg")
    return { error: "Formato não aceito. Envie a logo em PNG ou JPG." };
  const dataUrl = `data:${mime};base64,${bytes.toString("base64")}`;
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

// ---- App Assistec System: conta do dono e funcionários (Fases 1+D) -------
// Só ADMIN local cria/troca o acesso. A senha é própria do app (hash
// forte no servidor); a senha/hash local de funcionário nunca sobe.
// Funcionário entra com permissões (os/clientes/estoque/vendas/
// financeiro) conferidas no servidor a cada chamada.
export async function saveOwnerPanelAccountAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireAdmin();
  const email = normalizeOwnerEmail(formStr(formData, "email"));
  const password = formStr(formData, "password");
  const confirm = formStr(formData, "confirmPassword");
  const role =
    formStr(formData, "role") === "funcionario" ? "funcionario" : "dono";
  const permissions = {
    os: formStr(formData, "perm_os") === "on",
    clientes: formStr(formData, "perm_clientes") === "on",
    estoque: formStr(formData, "perm_estoque") === "on",
    vendas: formStr(formData, "perm_vendas") === "on",
    financeiro: formStr(formData, "perm_financeiro") === "on",
  };
  if (!isValidOwnerEmail(email)) {
    return {
      error:
        role === "funcionario"
          ? "Confira o email do funcionário: ele parece incompleto."
          : "Confira o email do dono: ele parece incompleto.",
    };
  }
  if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      error:
        "Crie uma senha do painel com pelo menos 10 caracteres, com letras e números. Não precisa ser a mesma senha do programa.",
    };
  }
  if (password !== confirm) {
    return { error: "As senhas não conferem. Digite a mesma senha nos dois campos." };
  }
  const result = await registerOwnerPanelAccount(email, password, {
    role,
    permissions,
  });
  if (!result.ok) return { error: result.error };
  revalidatePath("/configuracoes");
  return {
    ok: true,
    message:
      role === "funcionario"
        ? `Acesso do funcionário pronto para ${result.email}. Ele entra no App Assistec System com esse email e a senha que você acabou de criar, só com as permissões marcadas. As sessões dele foram encerradas.`
        : `Acesso do dono pronto para ${result.email}. Entre no App Assistec System com esse email e a senha que você acabou de criar. As sessões abertas foram encerradas por segurança.`,
  };
}

export async function deactivateAppEmployeeAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireAdmin();
  const email = normalizeOwnerEmail(formStr(formData, "email"));
  if (!isValidOwnerEmail(email)) {
    return { error: "Informe o email do funcionário para desativar." };
  }
  const result = await deactivateAppEmployee(email);
  if (!result.ok) return { error: result.error };
  revalidatePath("/configuracoes");
  return {
    ok: true,
    message: `Acesso de ${result.email} desativado. Ele não entra mais no app e as sessões dele foram encerradas.`,
  };
}

export async function revokeOwnerPanelSessionsAction(): Promise<ActionState> {
  await requireAdmin();
  const result = await revokeOwnerPanelSessions();
  if (!result.ok) return { error: result.error };
  return {
    ok: true,
    message:
      "Todas as sessões do painel foram encerradas. Quem estava dentro vai precisar entrar de novo.",
  };
}
