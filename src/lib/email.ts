import fs from "fs";
import path from "path";
import nodemailer from "nodemailer";
import { randomBytes } from "crypto";
import { dataDir, getActivatedLicense, hasCompletoPlan } from "./license";
import { prisma } from "./prisma";
import { money } from "./format";

// Avisos por email (OS pronta). A configuração fica em
// <pasta de dados>/email-config.json, fora do banco: a senha SMTP não
// entra nos backups do banco nem é exibida de volta na tela.
// O envio nunca pode travar a mudança de status da OS: quem chama
// recebe o resultado e grava o estado por canal na própria OS.

export type EmailPreset = "gmail" | "outlook" | "personalizado";

export type EmailConfig = {
  enabled: boolean;
  preset: EmailPreset;
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user: string;
  pass: string;
};

export const EMAIL_PRESETS: Record<
  Exclude<EmailPreset, "personalizado">,
  { host: string; port: number; secure: boolean }
> = {
  gmail: { host: "smtp.gmail.com", port: 587, secure: false },
  outlook: { host: "smtp.office365.com", port: 587, secure: false },
};

const DEFAULTS: EmailConfig = {
  enabled: false,
  preset: "gmail",
  host: EMAIL_PRESETS.gmail.host,
  port: EMAIL_PRESETS.gmail.port,
  secure: false,
  from: "",
  user: "",
  pass: "",
};

function configPath() {
  return path.join(dataDir(), "email-config.json");
}

export function readEmailConfig(): EmailConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), "utf8"));
    return { ...DEFAULTS, ...raw };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeEmailConfig(patch: Partial<EmailConfig>): EmailConfig {
  const next = { ...readEmailConfig(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), {
    mode: 0o600,
  });
  try {
    fs.chmodSync(configPath(), 0o600);
  } catch {
    /* Windows não aplica o modo POSIX; o arquivo fica na pasta do usuário */
  }
  return next;
}

// Configuração pronta para mostrar na tela: sem a senha, só se ela existe.
export function emailConfigForUi() {
  const { pass, ...rest } = readEmailConfig();
  return { ...rest, hasPassword: Boolean(pass) };
}

export function isValidEmail(value?: string | null): value is string {
  if (!value) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

function transport(cfg: EmailConfig) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });
}

export function friendlyEmailError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  const code = err?.code || "";
  if (code === "EAUTH" || err?.responseCode === 535) {
    return "Usuário ou senha recusados pelo servidor de email. Confira a senha — no Gmail e no Outlook é preciso usar uma senha de app, não a senha normal da conta.";
  }
  if (
    code === "ECONNECTION" ||
    code === "ETIMEDOUT" ||
    code === "ESOCKET" ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN"
  ) {
    return "Não foi possível conectar ao servidor de email. Confira servidor, porta e a conexão com a internet.";
  }
  if (code === "EENVELOPE") {
    return "O servidor recusou o endereço de email do destinatário ou do remetente.";
  }
  if (code === "ETLS" || code === "ESSL") {
    return "Falha na conexão segura com o servidor de email. Confira a opção de conexão segura (SSL/TLS) e a porta.";
  }
  const msg = (err?.message || "erro desconhecido").slice(0, 160);
  return `Falha ao enviar o email: ${msg}`;
}

async function send(cfg: EmailConfig, to: string, subject: string, text: string, html: string) {
  const fromName = (await prisma.settings
    .findUnique({ where: { id: "main" }, select: { tradeName: true } })
    .catch(() => null))?.tradeName?.trim();
  await transport(cfg).sendMail({
    from: fromName ? `"${fromName.replace(/"/g, "")}" <${cfg.from}>` : cfg.from,
    to,
    subject,
    text,
    html,
  });
}

export async function sendTestEmail(cfg: EmailConfig, to: string) {
  const settings = await prisma.settings
    .findUnique({ where: { id: "main" }, select: { tradeName: true } })
    .catch(() => null);
  const loja = settings?.tradeName?.trim();
  const subject = loja
    ? `Email de teste — ${loja}`
    : "Email de teste — Assistec System";
  const text =
    "Este é um email de teste do Assistec System.\n\n" +
    "Se você recebeu esta mensagem, os avisos por email estão funcionando: " +
    "quando uma OS entrar na bancada, o cliente recebe o link de acompanhamento, " +
    "e quando ficar pronta, recebe o aviso de retirada — tudo neste endereço de envio.";
  const html = `<p>Este é um <strong>email de teste</strong> do Assistec System.</p>
<p>Se você recebeu esta mensagem, os avisos por email estão funcionando: quando uma OS entrar na bancada, o cliente recebe o link de acompanhamento, e quando ficar pronta, recebe o aviso de retirada — tudo neste endereço de envio.</p>`;
  await send(cfg, to, subject, text, html);
}

export type ReadyEmailResult =
  | { status: "ENVIADO" }
  | { status: "FALHOU"; error: string }
  | { status: "SEM_EMAIL" }
  | { status: "DESATIVADO" };

// Envia o aviso de OS pronta e grava o resultado na OS.
// Nunca lança erro: falha de email não pode travar a mudança de status.
export async function notifyReadyByEmail(osId: string): Promise<ReadyEmailResult> {
  try {
    const cfg = readEmailConfig();
    if (!cfg.enabled) return { status: "DESATIVADO" };

    const os = await prisma.workOrder.findUnique({
      where: { id: osId },
      include: {
        customer: { select: { name: true, email: true } },
        device: { select: { brand: true, model: true } },
        payments: { where: { status: "PAGO" }, select: { amount: true } },
      },
    });
    if (!os) return { status: "DESATIVADO" };
    // Já avisado neste ciclo de "pronta": não duplica.
    if (os.emailNotifiedAt) return { status: "ENVIADO" };

    if (!isValidEmail(os.customer.email)) {
      await prisma.workOrder.update({
        where: { id: osId },
        data: { emailNotifyStatus: "SEM_EMAIL", emailNotifyError: null },
      });
      return { status: "SEM_EMAIL" };
    }

    const settings = await prisma.settings.findUnique({
      where: { id: "main" },
      select: { tradeName: true, phone: true },
    });
    const loja = settings?.tradeName?.trim() || "";
    const aparelho = `${os.device.brand} ${os.device.model}`.trim();
    const paid = os.payments.reduce((s, p) => s + p.amount, 0);
    const balance = Math.max(0, os.total - paid);
    const saldoLinha =
      balance > 0
        ? `Valor a pagar na retirada: ${money(balance)}.`
        : "Não há saldo pendente.";
    const contato = settings?.phone?.trim()
      ? `\n\nQualquer dúvida, responda este email ou chame no telefone/WhatsApp ${settings.phone.trim()}.`
      : "\n\nQualquer dúvida, é só responder este email.";

    const subject = loja
      ? `Seu aparelho está pronto — ${os.number} (${loja})`
      : `Seu aparelho está pronto — ${os.number}`;
    const abertura = loja
      ? `Aqui é da ${loja}. Seu aparelho (${aparelho}), da ordem de serviço ${os.number}, está pronto para retirada.`
      : `Seu aparelho (${aparelho}), da ordem de serviço ${os.number}, está pronto para retirada.`;
    const text = `Olá, ${os.customer.name}!\n\n${abertura}\n\n${saldoLinha}${contato}\n\nObrigado pela confiança!`;
    const html = `<p>Olá, ${escapeHtml(os.customer.name)}!</p>
<p>${escapeHtml(abertura)}</p>
<p>${escapeHtml(saldoLinha)}</p>
<p>${escapeHtml(contato.trim())}</p>
<p>Obrigado pela confiança!</p>`;

    try {
      await send(cfg, os.customer.email.trim(), subject, text, html);
    } catch (e) {
      const error = friendlyEmailError(e);
      await prisma.workOrder.update({
        where: { id: osId },
        data: { emailNotifyStatus: "FALHOU", emailNotifyError: error },
      });
      return { status: "FALHOU", error };
    }

    await prisma.workOrder.update({
      where: { id: osId },
      data: {
        emailNotifiedAt: new Date(),
        emailNotifyStatus: "ENVIADO",
        emailNotifyError: null,
      },
    });
    return { status: "ENVIADO" };
  } catch {
    // Qualquer falha inesperada aqui não pode derrubar a mudança de status.
    return { status: "FALHOU", error: "Falha inesperada ao enviar o email." };
  }
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}


// ---- Email de acompanhamento (link da OS ao entrar na bancada) ------------
// Recurso do plano Completo (acompanhar OS é nuvem). Uma vez por OS:
// trackingEmailSentAt marca o envio e o gatilho não repete a cada mudança
// de status; "Reenviar link" no detalhe da OS força um novo envio.
// Sem preço, defeito, senha ou IMEI — só loja, código, aparelho e link.
// Nunca lança: falha fica registrada na OS e não trava criação/status.
export type TrackingEmailResult =
  | { status: "ENVIADO" }
  | { status: "FALHOU"; error: string }
  | { status: "SEM_EMAIL" }
  | { status: "DESATIVADO" }
  | { status: "PLANO_ESSENCIAL" }
  | { status: "SEM_LICENCA" };

function trackingLink(token: string): string {
  const base = (
    process.env.ASSISTEC_TRACKING_BASE_URL?.trim() ||
    "https://acompanhar.assistecsystem.com.br"
  ).replace(/\/+$/, "");
  return `${base}/os/${token}`;
}

export async function notifyTrackingByEmail(
  osId: string,
  opts: { force?: boolean } = {}
): Promise<TrackingEmailResult> {
  try {
    const cfg = readEmailConfig();
    if (!cfg.enabled) return { status: "DESATIVADO" };
    if (!hasCompletoPlan()) {
      await prisma.workOrder.updateMany({
        where: { id: osId },
        data: { trackingEmailStatus: "PLANO_ESSENCIAL", trackingEmailError: null },
      });
      return { status: "PLANO_ESSENCIAL" };
    }
    // Sem chave ativada o link não sobe para a nuvem: não manda link morto.
    if (!getActivatedLicense()) return { status: "SEM_LICENCA" };

    const os = await prisma.workOrder.findUnique({
      where: { id: osId },
      include: {
        customer: { select: { name: true, email: true } },
        device: { select: { brand: true, model: true } },
      },
    });
    if (!os) return { status: "DESATIVADO" };
    if (os.trackingEmailSentAt && !opts.force) return { status: "ENVIADO" };

    if (!isValidEmail(os.customer.email)) {
      await prisma.workOrder.update({
        where: { id: osId },
        data: { trackingEmailStatus: "SEM_EMAIL", trackingEmailError: null },
      });
      return { status: "SEM_EMAIL" };
    }

    let token = os.publicToken;
    if (!token) {
      token = randomBytes(18).toString("base64url");
      await prisma.workOrder.update({ where: { id: osId }, data: { publicToken: token } });
    }
    const link = trackingLink(token);

    const settings = await prisma.settings.findUnique({
      where: { id: "main" },
      select: { tradeName: true, companyName: true, phone: true },
    });
    const realName = (v?: string | null) => {
      const c = (v || "").trim();
      return !c || c.toLowerCase() === "assistec system" ? "" : c;
    };
    const loja = realName(settings?.tradeName) || realName(settings?.companyName);
    const aparelho = `${os.device.brand} ${os.device.model}`.trim();
    const contato = settings?.phone?.trim()
      ? `\n\nQualquer dúvida, responda este email ou chame no telefone/WhatsApp ${settings.phone.trim()}.`
      : "\n\nQualquer dúvida, é só responder este email.";

    const subject = loja
      ? `Acompanhe seu reparo — ${os.number} (${loja})`
      : `Acompanhe seu reparo — ${os.number}`;
    const abertura = loja
      ? `Aqui é da ${loja}. Recebemos seu aparelho (${aparelho}) e abrimos a ordem de serviço ${os.number}.`
      : `Recebemos seu aparelho (${aparelho}) e abrimos a ordem de serviço ${os.number}.`;
    const text =
      `Olá, ${os.customer.name}!\n\n${abertura}\n\n` +
      `Você pode acompanhar o andamento pelo link:\n${link}\n\n` +
      `Guarde este email: o link mostra cada etapa até ficar pronto.${contato}\n\nObrigado pela confiança!`;
    const html = `<p>Olá, ${escapeHtml(os.customer.name)}!</p>
<p>${escapeHtml(abertura)}</p>
<p>Você pode acompanhar o andamento pelo link:<br><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>
<p>Guarde este email: o link mostra cada etapa até ficar pronto.</p>
<p>${escapeHtml(contato.trim())}</p>
<p>Obrigado pela confiança!</p>`;

    try {
      await send(cfg, os.customer.email.trim(), subject, text, html);
    } catch (e) {
      const error = friendlyEmailError(e);
      await prisma.workOrder.update({
        where: { id: osId },
        data: { trackingEmailStatus: "FALHOU", trackingEmailError: error },
      });
      return { status: "FALHOU", error };
    }

    await prisma.workOrder.update({
      where: { id: osId },
      data: {
        trackingEmailSentAt: new Date(),
        trackingEmailStatus: "ENVIADO",
        trackingEmailError: null,
      },
    });
    return { status: "ENVIADO" };
  } catch {
    return { status: "FALHOU", error: "Falha inesperada ao enviar o email de acompanhamento." };
  }
}
