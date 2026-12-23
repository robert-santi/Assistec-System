import fs from "fs";
import path from "path";
import { dataDir, deviceHash, getActivatedLicense } from "./license";
import { prisma } from "./prisma";
import { ensurePublicToken } from "./actions/helpers";
import { writePrivateFileSync } from "./secure-file";

// Acompanhar OS (Fase B): espelha um resumo MÍNIMO de cada OS na nuvem
// (Edge Function `tracking` do projeto Assistec-Nuvem) para o cliente
// acompanhar pelo link público acompanhar.assistecsystem.com.br/os/<token>.
// A página é uma só, genérica, publicada uma vez; o programa gera o link
// e mantém os dados atualizados sozinho — a loja não cria link nem mexe
// em hospedagem.
//
// O que sobe: código da OS, status, aparelho (marca/modelo), nome e
// telefone da loja, previsão e última atualização. O que NUNCA sobe:
// preço, nome/telefone/CPF do cliente, defeito, IMEI/série, senha e
// foto da OS (foto fica só no PC da loja — decisão do Robert).
//
// Regras de robustez: falha de rede nunca bloqueia nem desfaz a operação
// local. A sincronização roda em segundo plano; se falhar, a OS entra
// numa fila em memória com nova tentativa em 1 minuto, e o lote das OS
// abertas é re-sincronizado ao usar o programa (maybeSyncTrackingOnOpen),
// então qualquer mudança feita offline reflete na próxima abertura com
// internet. Sem licença ativada, nada sobe (o botão na tela da OS
// explica que precisa ativar).

const TRACKING_API_URL_DEFAULT =
  "https://pvceewmmhnsjebdjfwlj.supabase.co/functions/v1/tracking";
// Mesma publishable pública do Assistec-Nuvem usada no backup (Fase A).
const TRACKING_API_PUBLISHABLE_KEY =
  "sb_publishable_I2uc4AdUyO7bVaYrk2oEow_Szew8MVn";
const TRACKING_BASE_URL_DEFAULT = "https://acompanhar.assistecsystem.com.br";

const API_TIMEOUT_MS = 10_000;
const RETRY_MS = 60_000;
const BATCH_THROTTLE_MS = 30 * 60 * 1000;
const CHUNK = 100;

export type TrackingOrderPayload = {
  token: string;
  code: string;
  status: string;
  deviceLabel: string;
  shopName: string;
  shopPhone: string;
  forecastAt: string | null;
  updatedAt: string;
};

function trackingApiUrl() {
  return process.env.ASSISTEC_TRACKING_API_URL?.trim() || TRACKING_API_URL_DEFAULT;
}

function trackingPublishableKey() {
  return (
    process.env.ASSISTEC_TRACKING_API_KEY?.trim() || TRACKING_API_PUBLISHABLE_KEY
  );
}

/** Link público que o cliente abre (vai no botão "Acompanhar OS"). */
export function trackingUrl(token: string) {
  const base = (
    process.env.ASSISTEC_TRACKING_BASE_URL?.trim() || TRACKING_BASE_URL_DEFAULT
  ).replace(/\/+$/, "");
  return `${base}/os/${token}`;
}

export function hasTrackingLicense() {
  return Boolean(getActivatedLicense());
}

// ---- Estado para suporte (última sincronização / último erro) -------------
type TrackingSyncState = { lastSyncAt?: string; lastError?: string };

function statePath() {
  return path.join(dataDir(), "tracking-sync.json");
}

export function readTrackingSyncState(): TrackingSyncState {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8")) as TrackingSyncState;
  } catch {
    return {};
  }
}

function writeTrackingSyncState(patch: TrackingSyncState) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    writePrivateFileSync(
      statePath(),
      JSON.stringify({ ...readTrackingSyncState(), ...patch }, null, 2)
    );
  } catch {
    /* nunca quebra o programa por causa do acompanhamento */
  }
}

// ---- Montagem do payload mínimo ---------------------------------------------
/** Nome real da loja: o padrão "Assistec System" conta como não configurado
 *  (mesma regra dos impressos em src/lib/pdf.ts). */
export function shopDisplayName(tradeName?: string | null, companyName?: string | null) {
  const real = (v?: string | null) => {
    const c = (v || "").trim();
    return !c || c.toLowerCase() === "assistec system" ? "" : c;
  };
  return real(tradeName) || real(companyName) || "Minha oficina";
}

type OrderRow = {
  id: string;
  number: string;
  publicToken: string | null;
  status: string;
  estimatedReadyAt: Date | null;
  updatedAt: Date;
  device: { brand: string; model: string };
};

async function toPayload(
  os: OrderRow,
  shop: { name: string; phone: string }
): Promise<TrackingOrderPayload> {
  const token = await ensurePublicToken(os.id, os.publicToken);
  return {
    token,
    code: os.number,
    status: os.status,
    deviceLabel: `${os.device.brand} ${os.device.model}`.trim(),
    shopName: shop.name,
    shopPhone: shop.phone,
    forecastAt: os.estimatedReadyAt ? os.estimatedReadyAt.toISOString() : null,
    updatedAt: os.updatedAt.toISOString(),
  };
}

async function loadShop() {
  const s = await prisma.settings.findUnique({
    where: { id: "main" },
    select: { tradeName: true, companyName: true, phone: true },
  });
  return {
    name: shopDisplayName(s?.tradeName, s?.companyName),
    phone: (s?.phone || "").trim(),
  };
}

// ---- Chamada à Edge Function -------------------------------------------------
async function callTrackingApi(
  body: Record<string, unknown>
): Promise<{ ok: boolean; reason?: string }> {
  const license = getActivatedLicense();
  if (!license) return { ok: false, reason: "no_license" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(trackingApiUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: trackingPublishableKey(),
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
    if (data?.ok === true) return { ok: true };
    return {
      ok: false,
      reason: String(data?.reason || `http_${res.status}`),
    };
  } catch {
    return { ok: false, reason: "network" };
  } finally {
    clearTimeout(timer);
  }
}

async function upsertOrders(orders: TrackingOrderPayload[]) {
  for (let i = 0; i < orders.length; i += CHUNK) {
    const result = await callTrackingApi({
      action: "upsert",
      orders: orders.slice(i, i + CHUNK),
    });
    if (!result.ok) return result;
  }
  return { ok: true as const };
}

// ---- Sincronização de uma OS (criação / mudança de status / edição) ---------
const pendingIds = new Set<string>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flushPending();
  }, RETRY_MS);
  // Não segura o processo aberto só por causa da fila.
  (retryTimer as { unref?: () => void }).unref?.();
}

async function flushPending() {
  if (flushing || pendingIds.size === 0) return;
  flushing = true;
  const ids = [...pendingIds];
  pendingIds.clear();
  try {
    const ok = await syncWorkOrdersByIds(ids);
    if (!ok) {
      // Volta para a fila e tenta de novo em 1 minuto; o lote ao abrir o
      // programa também cobre qualquer perda desta fila (ex.: fechar o
      // programa com a sincronização pendente).
      for (const id of ids) pendingIds.add(id);
      scheduleRetry();
    }
  } finally {
    flushing = false;
  }
}

/**
 * Agenda a sincronização desta OS em segundo plano. Nunca lança e nunca
 * bloqueia quem chamou (criar OS, mudar status, editar dados).
 */
export function queueTrackingSync(workOrderId: string) {
  if (!getActivatedLicense()) return;
  pendingIds.add(workOrderId);
  void flushPending();
}

async function syncWorkOrdersByIds(ids: string[]): Promise<boolean> {
  try {
    const [orders, shop] = await Promise.all([
      prisma.workOrder.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          number: true,
          publicToken: true,
          status: true,
          estimatedReadyAt: true,
          updatedAt: true,
          device: { select: { brand: true, model: true } },
        },
      }),
      loadShop(),
    ]);
    if (orders.length === 0) return true;
    const payloads: TrackingOrderPayload[] = [];
    for (const os of orders) payloads.push(await toPayload(os, shop));
    const result = await upsertOrders(payloads);
    if (result.ok) {
      writeTrackingSyncState({
        lastSyncAt: new Date().toISOString(),
        lastError: "",
      });
    } else if (result.reason !== "no_license") {
      writeTrackingSyncState({ lastError: result.reason || "desconhecido" });
    }
    return result.ok;
  } catch {
    return false;
  }
}

// ---- Lote: OS abertas (+ entregues recentes) ao usar o programa -------------
let batchInFlight = false;
let lastBatchAt = 0;

/**
 * Re-sincroniza as OS em aberto (e as entregues nos últimos 30 dias, para
 * o status final refletir mesmo se a entrega foi feita offline). Chamado
 * no layout do app, com trava de 30 minutos entre lotes; roda em segundo
 * plano e nunca quebra a navegação.
 */
export function maybeSyncTrackingOnOpen(force = false) {
  if (batchInFlight || !getActivatedLicense()) return;
  const now = Date.now();
  if (!force && now - lastBatchAt < BATCH_THROTTLE_MS) return;
  lastBatchAt = now;
  batchInFlight = true;
  void (async () => {
    try {
      const deliveredSince = new Date(now - 30 * 24 * 60 * 60 * 1000);
      const orders = await prisma.workOrder.findMany({
        where: {
          OR: [
            { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
            { status: "ENTREGUE", deliveredAt: { gte: deliveredSince } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 500,
        select: {
          id: true,
          number: true,
          publicToken: true,
          status: true,
          estimatedReadyAt: true,
          updatedAt: true,
          device: { select: { brand: true, model: true } },
        },
      });
      if (orders.length === 0) return;
      const shop = await loadShop();
      const payloads: TrackingOrderPayload[] = [];
      for (const os of orders) payloads.push(await toPayload(os, shop));
      const result = await upsertOrders(payloads);
      if (result.ok) {
        writeTrackingSyncState({
          lastSyncAt: new Date().toISOString(),
          lastError: "",
        });
      } else {
        // Falhou (sem internet, por exemplo): libera nova tentativa no
        // próximo uso do programa em vez de esperar os 30 minutos.
        lastBatchAt = 0;
        if (result.reason !== "no_license") {
          writeTrackingSyncState({ lastError: result.reason || "desconhecido" });
        }
      }
    } catch {
      lastBatchAt = 0;
    } finally {
      batchInFlight = false;
    }
  })();
}

/** Remove OS do acompanhamento na nuvem (só as da própria licença). */
export async function deleteTrackingOrders(tokens: string[]) {
  if (tokens.length === 0) return { ok: true as const };
  return callTrackingApi({ action: "delete", tokens });
}
