import fs from "fs";
import path from "path";
import { dataDir, deviceHash, getActivatedLicense, hasCompletoPlan } from "./license";
import { prisma } from "./prisma";
import { ensurePublicToken } from "./actions/helpers";
import { writePrivateFileSync } from "./secure-file";
import {
  buildTrackingPayload,
  type TrackingOrderPayload,
  type TrackingShop,
} from "./tracking-payload";
import { parseBusinessHours } from "./business-hours";

// Acompanhar OS (Fase B): espelha um resumo MÍNIMO de cada OS na nuvem
// (Edge Function `tracking` do projeto Assistec-Nuvem) para o cliente
// acompanhar pelo link público acompanhar.assistecsystem.com.br/os/<token>.
// A página é uma só, genérica, publicada uma vez; o programa gera o link
// e mantém os dados atualizados sozinho — a loja não cria link nem mexe
// em hospedagem.
//
// Payload v2 (27/12/2026, protótipo aprovado): código, status/etapa,
// primeiro nome do cliente, aparelho (marca/modelo/tipo/cor), IMEI
// mascarado (4 últimos dígitos), acessórios, defeito informado,
// previsão, loja (nome/logo/telefone/endereço/horário) e expiração
// do link (90 dias após entrega/cancelamento). O que NUNCA sobe:
// preço, senha do aparelho, foto, CPF/CNPJ e telefone/email do
// cliente. A whitelist mora em tracking-payload.ts (módulo puro,
// testado) e é repetida na sanitização da Edge Function.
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

export type { TrackingOrderPayload };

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

/** Acompanhar OS é recurso do plano Completo. */
export function hasTrackingPlan() {
  return hasCompletoPlan();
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
  reportedIssue: string;
  accessoriesIn: string | null;
  estimatedReadyAt: Date | null;
  deliveredAt: Date | null;
  updatedAt: Date;
  customer: { name: string };
  device: {
    type: string;
    brand: string;
    model: string;
    color: string | null;
    imei: string | null;
    accessories: string | null;
  };
};

// Select único das duas sincronizações (uma OS e lote). Repare no que
// NÃO está aqui: senha do aparelho, preço/total, foto, CPF e contato
// do cliente nem são lidos do banco para o acompanhamento.
const ORDER_SELECT = {
  id: true,
  number: true,
  publicToken: true,
  status: true,
  reportedIssue: true,
  accessoriesIn: true,
  estimatedReadyAt: true,
  deliveredAt: true,
  updatedAt: true,
  customer: { select: { name: true } },
  device: {
    select: {
      type: true,
      brand: true,
      model: true,
      color: true,
      imei: true,
      accessories: true,
    },
  },
} as const;

async function toPayload(
  os: OrderRow,
  shop: TrackingShop
): Promise<TrackingOrderPayload> {
  const token = await ensurePublicToken(os.id, os.publicToken);
  return buildTrackingPayload(token, os, shop);
}

async function loadShop(): Promise<TrackingShop> {
  const s = await prisma.settings.findUnique({
    where: { id: "main" },
    select: {
      tradeName: true,
      companyName: true,
      phone: true,
      shopLogo: true,
      street: true,
      number: true,
      neighborhood: true,
      city: true,
      state: true,
      businessHours: true,
    },
  });
  const address = [
    [s?.street, s?.number].filter(Boolean).join(", "),
    s?.neighborhood,
    [s?.city, s?.state].filter(Boolean).join("/"),
  ]
    .filter(Boolean)
    .join(" — ");
  const hours = parseBusinessHours(s?.businessHours);
  return {
    name: shopDisplayName(s?.tradeName, s?.companyName),
    phone: (s?.phone || "").trim(),
    logo: s?.shopLogo || "",
    address,
    // Compacto: [fechado, abre, fecha, almoço início, almoço fim] x7.
    // A página calcula "aberta agora" no aparelho do cliente.
    hours: hours
      ? JSON.stringify(
          hours.map((d) => [
            d.closed ? 1 : 0,
            d.open,
            d.close,
            d.lunchStart || "",
            d.lunchEnd || "",
          ])
        )
      : "",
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
    const chunk = orders.slice(i, i + CHUNK);
    // Logo/horário/endereço da loja vão UMA vez no bloco `shop` (a
    // Edge Function mescla em cada OS gravada); repetir por OS
    // estouraria o teto de tamanho da chamada num lote grande.
    // shopName/shopPhone continuam por OS: a função antiga (antes do
    // deploy em pacote) ignora o bloco e a página antiga segue viva.
    const first = chunk[0];
    const result = await callTrackingApi({
      action: "upsert",
      shop: first
        ? {
            shopName: first.shopName,
            shopPhone: first.shopPhone,
            shopLogo: first.shopLogo,
            shopAddress: first.shopAddress,
            shopHours: first.shopHours,
          }
        : undefined,
      orders: chunk.map(({ shopLogo, shopAddress, shopHours, ...rest }) => rest),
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
  if (!getActivatedLicense() || !hasCompletoPlan()) return;
  pendingIds.add(workOrderId);
  void flushPending();
}

async function syncWorkOrdersByIds(ids: string[]): Promise<boolean> {
  try {
    const [orders, shop] = await Promise.all([
      prisma.workOrder.findMany({
        where: { id: { in: ids } },
        select: ORDER_SELECT,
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
 * Re-sincroniza as OS em aberto (e as entregues/canceladas nos últimos
 * 90 dias — a janela de validade do link — para o status final e a
 * expiração refletirem mesmo se a entrega foi feita offline). Chamado
 * no layout do app, com trava de 30 minutos entre lotes; roda em segundo
 * plano e nunca quebra a navegação.
 */
export function maybeSyncTrackingOnOpen(force = false) {
  if (batchInFlight || !getActivatedLicense() || !hasCompletoPlan()) return;
  const now = Date.now();
  if (!force && now - lastBatchAt < BATCH_THROTTLE_MS) return;
  lastBatchAt = now;
  batchInFlight = true;
  void (async () => {
    try {
      const deliveredSince = new Date(now - 90 * 24 * 60 * 60 * 1000);
      const orders = await prisma.workOrder.findMany({
        where: {
          OR: [
            { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
            { status: "ENTREGUE", deliveredAt: { gte: deliveredSince } },
            { status: "CANCELADA", updatedAt: { gte: deliveredSince } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 500,
        select: ORDER_SELECT,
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
