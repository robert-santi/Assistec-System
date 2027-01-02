import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { dataDir, deviceHash, getActivatedLicense, hasCompletoPlan } from "@/lib/license";
import { ownerApiUrl, ownerPublishableKey, queueOwnerSync } from "@/lib/owner-sync";
import { writePrivateFileSync } from "@/lib/secure-file";
import { DEVICE_TYPES, OS_STATUS, type OsStatus } from "@/lib/constants";
import { nextNumber, newPublicToken } from "@/lib/actions/helpers";
import { recalcOrder } from "@/lib/order-totals";
import { applyWorkOrderStatus } from "@/lib/order-status";
import { createSaleCore } from "@/lib/sale-core";
import { queueTrackingSync } from "@/lib/tracking-sync";
import { getSession } from "@/lib/auth";

// Fila de comandos do App Assistec System (Fases B+C, 31/12/2026).
//
// O dono (ou funcionário liberado) pede pelo celular; o pedido espera
// na nuvem ("aguardando o PC da loja") e ESTE programa — a fonte da
// verdade — puxa ao abrir, a cada 30 segundos e ao focar a janela, aplica no banco local
// com as mesmas regras do balcão e confirma (applied) ou recusa com
// motivo claro (rejected). Conflito nunca sobrescreve em silêncio:
// ex.: mudar status de OS que já mudou no PC volta recusado dizendo
// em que status ela está.
//
// Idempotência em duas camadas: a nuvem é única por
// (licença, client_id) e aqui guardamos os clientIds já aplicados
// (arquivo privado, teto 500) — se o ack falhar e o comando voltar,
// respondemos applied com o resultado guardado, sem aplicar duas
// vezes (não abre OS/venda duplicada).
//
// Falha de rede nunca quebra o programa; sem licença ou no plano
// Essencial, nada acontece. Depois de aplicar, o espelho do app é
// re-sincronizado (queueOwnerSync) para o celular ver o resultado.

const API_TIMEOUT_MS = 15_000;
const PERIODIC_MS = 30 * 1000;
const MAX_APPLIED_KEPT = 500;
// POST da tela de sincronização não repete a consulta se a abertura já
// acabou de rodar: devolve o estado da rodada (resumo na tela).
const RECENT_RUN_MS = 8 * 1000;

// Nomes canônicos da página do app (aliases antigos normalizados).
type CommandType =
  | "create_customer"
  | "create_order"
  | "update_order_status"
  | "add_order_note"
  | "create_sale";

const COMMAND_ALIASES: Record<string, CommandType> = {
  create_work_order: "create_order",
  set_os_status: "update_order_status",
  add_os_note: "add_order_note",
};

type RemoteCommand = {
  id: string;
  clientId: string;
  type: CommandType;
  payload: Record<string, unknown>;
  createdAt: string | null;
};

type CommandResult = Record<string, unknown>;

export type AppSyncDetail = {
  label: string;
  status: "applied" | "rejected" | "pending";
  reason?: string;
};

export type AppSyncState = {
  runId: number;
  phase: "idle" | "checking" | "applying" | "done" | "error";
  total: number;
  applied: number;
  rejected: number;
  currentLabel: string;
  finishedAt: string | null;
  message: string;
  details: AppSyncDetail[];
};

// Estado em globalThis: layout, rota e periódico podem cair em bundles
// diferentes do Next, mas é o mesmo processo e a mesma fila.
type Store = {
  state: AppSyncState;
  inFlight: boolean;
  startedOnOpen: boolean;
  periodicTimer: ReturnType<typeof setInterval> | null;
  lastFinishedAt: number;
};
const globalStore = globalThis as unknown as { __assistecAppSync?: Store };
const store: Store = (globalStore.__assistecAppSync ??= {
  state: {
    runId: 0,
    phase: "idle",
    total: 0,
    applied: 0,
    rejected: 0,
    currentLabel: "",
    finishedAt: null,
    message: "",
    details: [],
  },
  inFlight: false,
  startedOnOpen: false,
  periodicTimer: null,
  lastFinishedAt: 0,
});

export function getAppSyncState(): AppSyncState {
  return { ...store.state, details: [...store.state.details] };
}

function setState(patch: Partial<AppSyncState>) {
  store.state = { ...store.state, ...patch };
}

// Recusa esperada (conflito, caixa fechado, estoque): volta ao app com
// este motivo. Erro inesperado NÃO vira recusa — o comando continua
// pendente e tenta de novo na próxima rodada.
class CommandRejected extends Error {}

function text(value: unknown, max = 1000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function digits(value: string): string {
  const d = value.replace(/\D/g, "");
  // +55 na frente não é outro telefone.
  return d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// ---- Idempotência local -------------------------------------------------------
type AppliedEntry = { clientId: string; result: CommandResult; at: string };

function appliedPath() {
  return path.join(dataDir(), "owner-commands-applied.json");
}

function readApplied(): AppliedEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(appliedPath(), "utf8")) as {
      applied?: AppliedEntry[];
    };
    return Array.isArray(parsed.applied) ? parsed.applied : [];
  } catch {
    return [];
  }
}

function rememberApplied(clientId: string, result: CommandResult) {
  try {
    const entries = readApplied().filter((e) => e.clientId !== clientId);
    entries.push({ clientId, result, at: new Date().toISOString() });
    fs.mkdirSync(dataDir(), { recursive: true });
    writePrivateFileSync(
      appliedPath(),
      JSON.stringify({ applied: entries.slice(-MAX_APPLIED_KEPT) }, null, 2)
    );
  } catch {
    /* se não gravar, o ack ainda confirma na nuvem; risco residual é
       só se o ack também falhar — a próxima rodada reaplica com as
       proteções de cada tipo (reuso de cliente, status idempotente) */
  }
}

// ---- Chamada à Edge Function ---------------------------------------------------
async function callOwnerPanel(
  body: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const license = getActivatedLicense();
  if (!license) return null;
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
        ...body,
        licenseKey: license.key,
        deviceHash: deviceHash(),
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    return data?.ok === true ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Quem assina a aplicação no PC: usuário logado agora, se houver. No
// periódico sem ninguém logado, null — cada tipo resolve o autor
// (primeiro ADMIN ativo) ou recusa com motivo.
async function currentActor(): Promise<{ id: string } | null> {
  try {
    const session = await getSession();
    return session ? { id: session.id } : null;
  } catch {
    return null;
  }
}

async function firstAdminId(): Promise<string | null> {
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", active: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return admin?.id || null;
}

// ---- Aplicação de cada tipo -----------------------------------------------------
async function findOrCreateCustomer(
  name: string,
  phone: string
): Promise<{ customerId: string; reused: boolean }> {
  const phoneDigits = digits(phone);
  const wantedName = normalizeName(name);
  const candidates = await prisma.customer.findMany({
    where: { active: true },
    select: { id: true, name: true, phone: true, whatsapp: true },
    take: 5000,
  });
  const byPhone = phoneDigits
    ? candidates.find(
        (c) =>
          digits(c.phone || "") === phoneDigits ||
          digits(c.whatsapp || "") === phoneDigits
      )
    : undefined;
  const existing =
    byPhone || candidates.find((c) => normalizeName(c.name) === wantedName);
  if (existing) {
    // Completa telefone que faltava, sem sobrescrever o que já existe.
    if (phone && (!existing.phone || !existing.whatsapp)) {
      await prisma.customer.update({
        where: { id: existing.id },
        data: {
          phone: existing.phone || phone,
          whatsapp: existing.whatsapp || phone,
        },
      });
    }
    return { customerId: existing.id, reused: true };
  }
  const created = await prisma.customer.create({
    data: {
      type: "PF",
      name,
      document: "",
      phone: phone || null,
      whatsapp: phone || null,
    },
  });
  return { customerId: created.id, reused: false };
}

async function applyCreateCustomer(
  payload: Record<string, unknown>
): Promise<CommandResult> {
  const name = text(payload.name, 120);
  const phone = text(payload.phone, 24);
  if (name.length < 2) throw new CommandRejected("Informe o nome do cliente.");
  const { customerId, reused } = await findOrCreateCustomer(name, phone);
  return { customerId, reused };
}

async function applyCreateWorkOrder(
  payload: Record<string, unknown>
): Promise<CommandResult> {
  const customerName = text(payload.customerName, 120);
  const customerPhone = text(payload.customerPhone, 24);
  const brand = text(payload.deviceBrand ?? payload.brand, 60);
  const model = text(payload.deviceModel ?? payload.model, 80);
  const reportedIssue = text(payload.reportedIssue, 1000);
  if (customerName.length < 2 || (!brand && !model) || !reportedIssue) {
    throw new CommandRejected(
      "Faltou cliente, aparelho ou defeito para abrir a OS. Confira no app e tente de novo."
    );
  }
  const deviceTypeRaw = text(payload.deviceType, 32).toUpperCase();
  const deviceType = deviceTypeRaw in DEVICE_TYPES ? deviceTypeRaw : "CELULAR";
  const totalRaw = typeof payload.total === "number" ? payload.total : 0;
  const total = Number.isFinite(totalRaw) && totalRaw > 0
    ? Math.round(totalRaw * 100) / 100
    : 0;
  const forecastRaw = text(payload.forecastAt, 64);
  const forecast = forecastRaw ? new Date(forecastRaw) : null;

  const { customerId } = await findOrCreateCustomer(customerName, customerPhone);
  const device = await prisma.device.create({
    data: { customerId, type: deviceType, brand, model },
  });
  const settings = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { warrantyDefaultDays: true },
  });
  const number = await nextNumber("os");
  const os = await prisma.workOrder.create({
    data: {
      number,
      publicToken: newPublicToken(),
      customerId,
      deviceId: device.id,
      status: "ABERTA",
      origin: "APP",
      reportedIssue,
      internalNotes: "Aberta pelo App Assistec System (celular).",
      warrantyDays: settings?.warrantyDefaultDays || 90,
      estimatedReadyAt:
        forecast && !Number.isNaN(forecast.getTime()) ? forecast : null,
      // Valor fechado pelo celular entra como serviço inteiro (a OS
      // fatura o serviço; peça interna continua escondida, como no
      // balcão). Sem valor, a OS abre zerada para orçar no PC.
      laborTotal: total,
      total,
      items:
        total > 0
          ? {
              create: {
                type: "SERVICO",
                description: "Serviço (aberto pelo app)",
                qty: 1,
                unitPrice: total,
                cost: 0,
              },
            }
          : undefined,
      events: {
        create: {
          userId: null,
          type: "CRIADA",
          message: `OS ${number} aberta pelo App Assistec System (celular).`,
        },
      },
    },
  });
  if (total > 0) await recalcOrder(os.id);
  queueTrackingSync(os.id);
  return { osId: os.id, osCode: number };
}

async function findOrder(payload: Record<string, unknown>) {
  const osId = text(payload.orderId ?? payload.osId, 64);
  const osCode = text(payload.orderCode ?? payload.osCode, 32);
  const select = {
    id: true,
    number: true,
    status: true,
    internalNotes: true,
    updatedAt: true,
  } as const;
  if (osId) {
    return prisma.workOrder.findUnique({ where: { id: osId }, select });
  }
  if (osCode) {
    return prisma.workOrder.findUnique({ where: { number: osCode }, select });
  }
  return null;
}

async function applySetOsStatus(
  payload: Record<string, unknown>,
  actor: { id: string } | null
): Promise<CommandResult> {
  const status = text(payload.status, 32).toUpperCase();
  const baseStatus = text(payload.baseStatus, 32).toUpperCase();
  if (!(status in OS_STATUS) || (baseStatus && !(baseStatus in OS_STATUS))) {
    throw new CommandRejected("Status inválido. Atualize o app e tente de novo.");
  }
  const os = await findOrder(payload);
  if (!os) {
    throw new CommandRejected(
      "Esta OS não existe mais no PC da loja. Confira no programa."
    );
  }
  // Já está no destino: aplicado idempotente (ex.: alguém já mudou no
  // balcão para o mesmo status que o celular pediu).
  if (os.status === status) {
    return { osId: os.id, osCode: os.number, status };
  }
  // Conflito de verdade: a OS mudou no PC depois que o celular viu
  // (baseStatus diferente, ou updatedAt mais novo que o baseUpdatedAt
  // que a página manda) e não foi para o destino pedido. Recusa
  // explicando — nunca sobrescreve o que o balcão fez.
  const baseUpdatedAtRaw = text(payload.baseUpdatedAt, 64);
  const baseUpdatedAt = baseUpdatedAtRaw ? new Date(baseUpdatedAtRaw) : null;
  const changedSinceSeen =
    (baseStatus && os.status !== baseStatus) ||
    (baseUpdatedAt &&
      !Number.isNaN(baseUpdatedAt.getTime()) &&
      os.updatedAt.getTime() > baseUpdatedAt.getTime() + 1000);
  if (changedSinceSeen) {
    const label = OS_STATUS[os.status as OsStatus]?.label || os.status;
    throw new CommandRejected(
      `A ${os.number} já mudou no PC e está em "${label}". Confira no programa e, se ainda quiser mudar, peça de novo pelo app.`
    );
  }
  try {
    await applyWorkOrderStatus(os.id, status as OsStatus, actor, {
      message: `Status alterado para ${OS_STATUS[status as OsStatus].label} pelo App Assistec System (celular).`,
    });
  } catch (error) {
    // Falta de administrador para a baixa de peça é recusa clara, não
    // erro transitório (ver order-status.ts).
    if (error instanceof Error && error.message.includes("administrador ativo")) {
      throw new CommandRejected(error.message);
    }
    throw error;
  }
  return { osId: os.id, osCode: os.number, status };
}

async function applyAddOsNote(
  payload: Record<string, unknown>
): Promise<CommandResult> {
  const note = text(payload.note, 1000);
  if (!note) throw new CommandRejected("Escreva a anotação.");
  const os = await findOrder(payload);
  if (!os) {
    throw new CommandRejected(
      "Esta OS não existe mais no PC da loja. Confira no programa."
    );
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const prefix = `[App ${pad(now.getDate())}/${pad(now.getMonth() + 1)} ${pad(now.getHours())}:${pad(now.getMinutes())}] `;
  await prisma.workOrder.update({
    where: { id: os.id },
    data: {
      internalNotes: os.internalNotes
        ? `${os.internalNotes}\n${prefix}${note}`
        : `${prefix}${note}`,
    },
  });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: os.id,
      userId: null,
      type: "ATUALIZADA",
      message: "Anotação adicionada pelo App Assistec System (celular).",
    },
  });
  return { osId: os.id, osCode: os.number };
}

async function applyCreateSale(
  payload: Record<string, unknown>,
  actor: { id: string } | null
): Promise<CommandResult> {
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems.map((raw) => {
    const item = (raw || {}) as Record<string, unknown>;
    return {
      productId: text(item.productId, 64) || null,
      description: text(item.description, 120),
      qty: typeof item.qty === "number" ? item.qty : Number(item.qty),
      unitPrice:
        typeof item.unitPrice === "number"
          ? item.unitPrice
          : Number(item.unitPrice),
    };
  });
  const rawPayments = Array.isArray(payload.payments) ? payload.payments : [];
  const payments = rawPayments.map((raw) => {
    const payment = (raw || {}) as Record<string, unknown>;
    return {
      method: text(payment.method, 32).toUpperCase(),
      amount:
        typeof payment.amount === "number"
          ? payment.amount
          : Number(payment.amount),
    };
  });
  const discount =
    typeof payload.discount === "number" ? payload.discount : 0;

  // Venda entra no caixa aberto, igual ao balcão: sem caixa aberto não
  // há onde conferir o dinheiro depois, então recusa com motivo.
  const register = await prisma.cashRegister.findFirst({
    where: { status: "ABERTO" },
    orderBy: { openedAt: "desc" },
    select: { id: true },
  });
  if (!register) {
    throw new CommandRejected(
      "O caixa está fechado no PC da loja. Abra o caixa no programa e faça a venda de novo pelo app."
    );
  }
  const actorId = actor?.id || (await firstAdminId());
  if (!actorId) {
    throw new CommandRejected(
      "Não há administrador ativo no programa para registrar a venda. Faça a venda no PC da loja."
    );
  }
  try {
    const sale = await createSaleCore({
      actorId,
      registerId: register.id,
      items,
      discount,
      payments,
      honorItemPrice: true,
      notes: "Venda pelo App Assistec System (celular).",
    });
    return { saleId: sale.saleId, saleCode: sale.number, total: sale.total };
  } catch (error) {
    // Estoque/produto/pagamento são recusas claras para o app, não
    // erro transitório: repetir igual daria o mesmo resultado.
    if (error instanceof Error) throw new CommandRejected(error.message);
    throw error;
  }
}

function commandLabel(command: RemoteCommand): string {
  const p = command.payload;
  switch (command.type) {
    case "create_customer":
      return `Cliente ${text(p.name, 60)}`;
    case "create_order":
      return `Nova OS — ${text(p.customerName, 60)} (${text(p.deviceBrand ?? p.brand, 30)} ${text(p.deviceModel ?? p.model, 40)})`.trim();
    case "update_order_status": {
      const status = text(p.status, 32).toUpperCase();
      const label = OS_STATUS[status as OsStatus]?.label || status;
      return `${text(p.orderCode ?? p.osCode, 32) || "OS"}: status para ${label}`;
    }
    case "add_order_note":
      return `${text(p.orderCode ?? p.osCode, 32) || "OS"}: anotação`;
    case "create_sale": {
      const count = Array.isArray(p.items) ? p.items.length : 0;
      return `Venda pelo celular (${count} ${count === 1 ? "item" : "itens"})`;
    }
    default:
      return "Pedido do app";
  }
}

/**
 * Aplica um comando já puxado (exportado para os testes com banco
 * temporário; em produção quem chama é a rodada de sincronização).
 * Recusa esperada lança erro com o motivo em pt-BR para o app.
 */
export async function applyAppCommand(
  command: RemoteCommand,
  actor: { id: string } | null
): Promise<CommandResult> {
  switch (COMMAND_ALIASES[command.type] || command.type) {
    case "create_customer":
      return applyCreateCustomer(command.payload);
    case "create_order":
      return applyCreateWorkOrder(command.payload);
    case "update_order_status":
      return applySetOsStatus(command.payload, actor);
    case "add_order_note":
      return applyAddOsNote(command.payload);
    case "create_sale":
      return applyCreateSale(command.payload, actor);
    default:
      throw new CommandRejected("Tipo de pedido não reconhecido pelo programa.");
  }
}

// ---- Rodada de sincronização -----------------------------------------------------
async function runAppSync(): Promise<AppSyncState> {
  if (store.inFlight) return getAppSyncState();
  if (!getActivatedLicense() || !hasCompletoPlan()) {
    setState({ phase: "idle", total: 0, applied: 0, rejected: 0, details: [] });
    return getAppSyncState();
  }
  store.inFlight = true;
  // Checking é silencioso: a tela só aparece se houver fila de verdade.
  setState({
    phase: "checking",
    total: 0,
    applied: 0,
    rejected: 0,
    currentLabel: "",
    message: "",
    details: [],
  });
  try {
    const pulled = await callOwnerPanel({ action: "command_pull" });
    if (!pulled) {
      setState({
        phase: "error",
        finishedAt: new Date().toISOString(),
        message: "Sem conexão com a nuvem agora. A fila tenta de novo em instantes.",
      });
      return getAppSyncState();
    }
    const commands = (Array.isArray(pulled.commands)
      ? pulled.commands
      : []) as RemoteCommand[];
    if (!commands.length) {
      setState({ phase: "idle", finishedAt: new Date().toISOString() });
      return getAppSyncState();
    }
    setState({ phase: "applying", total: commands.length });
    const actor = await currentActor();
    const appliedBefore = new Map(
      readApplied().map((e) => [e.clientId, e.result])
    );
    const acks: Array<Record<string, unknown>> = [];
    const details: AppSyncDetail[] = [];
    let applied = 0;
    let rejected = 0;
    for (const command of commands) {
      const label = commandLabel(command);
      setState({ currentLabel: label });
      const already = appliedBefore.get(command.clientId);
      if (already) {
        // Ack anterior falhou: já aplicamos, só confirma de novo.
        applied++;
        details.push({ label, status: "applied" });
        acks.push({ id: command.id, status: "applied", result: already });
        setState({ applied, rejected, details: [...details] });
        continue;
      }
      try {
        const result = await applyAppCommand(command, actor);
        rememberApplied(command.clientId, result);
        applied++;
        details.push({ label, status: "applied" });
        acks.push({ id: command.id, status: "applied", result });
      } catch (error) {
        if (error instanceof CommandRejected) {
          rejected++;
          details.push({ label, status: "rejected", reason: error.message });
          acks.push({ id: command.id, status: "rejected", reason: error.message });
        } else {
          // Inesperado: não confirma nem recusa — fica pendente para a
          // próxima rodada, sem travar os outros comandos da fila.
          console.error("owner-commands: falha inesperada", command.type, error);
          details.push({
            label,
            status: "pending",
            reason: "Não deu para aplicar agora; tenta de novo em instantes.",
          });
        }
      }
      setState({ applied, rejected, details: [...details] });
    }
    if (acks.length) {
      // Se o ack falhar, a idempotência local protege a próxima rodada.
      await callOwnerPanel({ action: "command_ack", results: acks });
    }
    if (applied > 0) queueOwnerSync();
    const message =
      rejected > 0
        ? `${applied} ${applied === 1 ? "pedido aplicado" : "pedidos aplicados"}, ${rejected} ${rejected === 1 ? "recusado" : "recusados"} — veja o motivo abaixo.`
        : `${applied} ${applied === 1 ? "pedido do celular aplicado" : "pedidos do celular aplicados"}.`;
    setState({
      runId: store.state.runId + 1,
      phase: "done",
      currentLabel: "",
      finishedAt: new Date().toISOString(),
      message,
      details,
    });
    return getAppSyncState();
  } catch (error) {
    console.error("owner-commands: rodada falhou", error);
    setState({
      phase: "error",
      currentLabel: "",
      finishedAt: new Date().toISOString(),
      message: "Não deu para sincronizar agora. A fila tenta de novo em instantes.",
    });
    return getAppSyncState();
  } finally {
    store.inFlight = false;
    store.lastFinishedAt = Date.now();
  }
}

function ensurePeriodic() {
  if (store.periodicTimer) return;
  store.periodicTimer = setInterval(() => {
    // Periódico é silencioso (sem tela): só mantém a fila andando com
    // o programa aberto, junto do espelho de 2 minutos do app.
    void runAppSync();
  }, PERIODIC_MS);
  (store.periodicTimer as { unref?: () => void }).unref?.();
}

/**
 * Ao abrir o programa (layout): puxa a fila uma vez e arma o periódico
 * de 2 minutos. Trava em memória — navegar entre telas não repete.
 */
export function startAppSyncOnOpen() {
  if (!getActivatedLicense() || !hasCompletoPlan()) return;
  ensurePeriodic();
  if (store.startedOnOpen) return;
  store.startedOnOpen = true;
  void runAppSync();
}

/**
 * Disparo da tela de sincronização (POST /api/app-sync): se a rodada da
 * abertura acabou de terminar, devolve o estado dela (para o resumo
 * aparecer); senão, puxa a fila agora.
 */
export function triggerAppSync(): AppSyncState {
  ensurePeriodic();
  store.startedOnOpen = true;
  if (
    !store.inFlight &&
    Date.now() - store.lastFinishedAt > RECENT_RUN_MS
  ) {
    void runAppSync();
  }
  return getAppSyncState();
}
