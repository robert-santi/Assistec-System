import fs from "fs";
import path from "path";
import { dataDir, deviceHash, getActivatedLicense, hasCompletoPlan } from "./license";
import { prisma } from "./prisma";
import { shopDisplayName } from "./tracking-sync";
import { writePrivateFileSync } from "./secure-file";
import {
  buildOwnerReports,
  MAX_REPORT_RECEIPTS,
  MAX_REPORT_SALES,
  REPORT_PERIOD_DAYS,
} from "./owner-reports";

// Painel do administrador: espelha um snapshot resumido da loja na nuvem
// (Edge Function `owner-panel` do projeto Assistec-Nuvem) para o dono
// consultar pelo navegador (email/senha do painel ou chave de licença) —
// OS abertas/recentes com cliente/total/saldo, resumo de caixa, estoque
// sem custo e, desde a Fase 1 (27/12/2026), relatórios somente leitura de
// 90 dias (vendas por forma/vendedor com comissão estimada, OS por
// status/tempo médio, giro e valor do estoque a preço de venda,
// financeiro a receber/pagar). Ver src/lib/owner-reports.ts.
//
// O que NUNCA sobe: foto de OS, CPF/documento, IMEI/série, senha do
// aparelho, defeito/diagnóstico e custo de produto (price é só o preço
// de venda; custo ficou fora desta base para reduzir a sensibilidade do
// espelho).
//
// Regras de robustez (mesmas do tracking-sync): falha de rede nunca
// bloqueia nem desfaz a operação local. A sincronização roda em segundo
// plano ao usar o programa (maybeSyncOwnerOnOpen, junto do tracking),
// repete a cada 2 minutos com o programa aberto e é agendada nos mesmos
// pontos do queueTrackingSync (queueOwnerSync, com debounce). Sem
// licença ativada, nada sobe.

const OWNER_API_URL_DEFAULT =
  "https://pvceewmmhnsjebdjfwlj.supabase.co/functions/v1/owner-panel";
// Mesma publishable pública do Assistec-Nuvem usada no backup/tracking.
const OWNER_API_PUBLISHABLE_KEY =
  "sb_publishable_I2uc4AdUyO7bVaYrk2oEow_Szew8MVn";

const API_TIMEOUT_MS = 10_000;
const PERIODIC_MS = 2 * 60 * 1000;
const DEBOUNCE_MS = 5_000;
const MAX_ORDERS = 500;
const MAX_STOCK_ITEMS = 1000;
const MAX_RECENT = 20;

export function ownerApiUrl() {
  return process.env.ASSISTEC_OWNER_API_URL?.trim() || OWNER_API_URL_DEFAULT;
}

export function ownerPublishableKey() {
  return process.env.ASSISTEC_OWNER_API_KEY?.trim() || OWNER_API_PUBLISHABLE_KEY;
}

// ---- Estado para suporte (última sincronização / último erro) -------------
type OwnerSyncState = { lastSyncAt?: string; lastError?: string };

function statePath() {
  return path.join(dataDir(), "owner-sync.json");
}

export function readOwnerSyncState(): OwnerSyncState {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8")) as OwnerSyncState;
  } catch {
    return {};
  }
}

function writeOwnerSyncState(patch: OwnerSyncState) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    writePrivateFileSync(
      statePath(),
      JSON.stringify({ ...readOwnerSyncState(), ...patch }, null, 2)
    );
  } catch {
    /* nunca quebra o programa por causa do painel do dono */
  }
}

// ---- Montagem do snapshot ----------------------------------------------------
function round2(n: number) {
  return Math.round(n * 100) / 100;
}

async function buildSnapshot() {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const since7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sinceReport = new Date(
    now.getTime() - REPORT_PERIOD_DAYS * 24 * 60 * 60 * 1000
  );

  const [settings, orders, openRegister, sales30, paymentsToday, recentSales, recentMovements, products, activeStock, reportSales, reportReceipts, reportOrders, reportProducts, soldItems, payables, openSales] =
    await Promise.all([
      prisma.settings.findUnique({
        where: { id: "main" },
        select: { tradeName: true, companyName: true, phone: true },
      }),
      // OS abertas + entregues/canceladas recentes (30 dias), mais
      // recentes primeiro, no limite do contrato.
      prisma.workOrder.findMany({
        where: {
          OR: [
            { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
            { status: { in: ["ENTREGUE", "CANCELADA"] }, updatedAt: { gte: since30 } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: MAX_ORDERS,
        select: {
          id: true,
          number: true,
          status: true,
          total: true,
          estimatedReadyAt: true,
          createdAt: true,
          updatedAt: true,
          customer: { select: { name: true } },
          device: { select: { brand: true, model: true } },
          payments: {
            where: { status: "PAGO" },
            select: { amount: true },
          },
        },
      }),
      prisma.cashRegister.findFirst({
        where: { status: "ABERTO" },
        orderBy: { openedAt: "desc" },
        select: { openedAt: true },
      }),
      // Vendas pagas dos últimos 30 dias: base de hoje/7/30 e métodos.
      prisma.sale.findMany({
        where: { status: "PAGA", createdAt: { gte: since30 } },
        select: {
          total: true,
          paymentMethod: true,
          createdAt: true,
          payments: { select: { method: true, amount: true } },
        },
      }),
      // Recebimentos de OS/notas de hoje (venda do PDV não gera Payment,
      // então não há contagem dupla com as vendas acima).
      prisma.payment.findMany({
        where: { status: "PAGO", paidAt: { gte: startOfToday } },
        select: { amount: true, method: true },
      }),
      prisma.sale.findMany({
        where: { status: { in: ["PAGA", "EM_ABERTO"] } },
        orderBy: { createdAt: "desc" },
        take: MAX_RECENT,
        select: { number: true, total: true, paymentMethod: true, createdAt: true },
      }),
      prisma.cashMovement.findMany({
        orderBy: { createdAt: "desc" },
        take: MAX_RECENT,
        select: { type: true, method: true, amount: true, notes: true, createdAt: true },
      }),
      prisma.product.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        take: MAX_STOCK_ITEMS,
        select: { id: true, name: true, sku: true, stock: true, minStock: true, salePrice: true },
      }),
      // Contagem total e de itens baixos sobre TODOS os ativos, mesmo se
      // a lista de itens acima for cortada no limite do contrato.
      prisma.product.findMany({
        where: { active: true },
        select: { stock: true, minStock: true },
      }),
      // Relatórios Fase 1 (90 dias), selects estreitos: nunca senha/hash,
      // custo, CPF, IMEI, defeito ou foto. Tetos +1 para saber se cortou.
      prisma.sale.findMany({
        where: { status: "PAGA", createdAt: { gte: sinceReport } },
        orderBy: { createdAt: "desc" },
        take: MAX_REPORT_SALES + 1,
        select: {
          total: true,
          paymentMethod: true,
          createdAt: true,
          user: { select: { name: true, commissionPercent: true } },
        },
      }),
      prisma.payment.findMany({
        where: { status: "PAGO", paidAt: { gte: sinceReport } },
        orderBy: { paidAt: "desc" },
        take: MAX_REPORT_RECEIPTS + 1,
        select: { amount: true, method: true, paidAt: true },
      }),
      // Abertas (todas, para saldo/atraso) + fechadas do período: limita
      // o espelho sem perder a receber nem o tempo médio de 90 dias.
      prisma.workOrder.findMany({
        where: {
          OR: [
            { status: { notIn: ["ENTREGUE", "CANCELADA"] } },
            { createdAt: { gte: sinceReport } },
            { deliveredAt: { gte: sinceReport } },
          ],
        },
        select: {
          status: true,
          total: true,
          createdAt: true,
          deliveredAt: true,
          startedAt: true,
          finishedAt: true,
          estimatedReadyAt: true,
          payments: { where: { status: "PAGO" }, select: { amount: true } },
        },
      }),
      prisma.product.findMany({
        where: { active: true },
        select: { name: true, stock: true, minStock: true, salePrice: true },
      }),
      prisma.saleItem.findMany({
        where: { sale: { status: "PAGA", createdAt: { gte: sinceReport } } },
        select: { description: true, qty: true, unitPrice: true },
      }),
      prisma.payable.findMany({
        where: { kind: "PAGAR", status: { in: ["ABERTO", "PARCIAL"] } },
        orderBy: { dueDate: "asc" },
        take: 200,
        select: {
          description: true,
          amount: true,
          paidAmount: true,
          dueDate: true,
          supplier: { select: { name: true } },
        },
      }),
      prisma.sale.aggregate({
        where: { status: "EM_ABERTO" },
        _sum: { total: true },
      }),
    ]);

  const todaySalesList = sales30.filter((s) => s.createdAt >= startOfToday);
  const todayByMethod: Record<string, number> = {};
  for (const s of todaySalesList) {
    if (s.payments.length) {
      for (const pay of s.payments) {
        todayByMethod[pay.method] = round2((todayByMethod[pay.method] || 0) + pay.amount);
      }
    } else {
      todayByMethod[s.paymentMethod] = round2((todayByMethod[s.paymentMethod] || 0) + s.total);
    }
  }
  for (const p of paymentsToday) {
    todayByMethod[p.method] = round2((todayByMethod[p.method] || 0) + p.amount);
  }
  const sumSales = (list: typeof sales30) => round2(list.reduce((s, v) => s + v.total, 0));

  return {
    shop: {
      name: shopDisplayName(settings?.tradeName, settings?.companyName),
      phone: (settings?.phone || "").trim(),
    },
    orders: orders.map((os) => {
      const paid = os.payments.reduce((s, p) => s + p.amount, 0);
      return {
        id: os.id,
        code: os.number,
        status: os.status,
        customerName: os.customer.name,
        deviceLabel: `${os.device.brand} ${os.device.model}`.trim(),
        total: round2(os.total),
        balance: round2(os.total - paid),
        forecastAt: os.estimatedReadyAt ? os.estimatedReadyAt.toISOString() : null,
        createdAt: os.createdAt.toISOString(),
        updatedAt: os.updatedAt.toISOString(),
      };
    }),
    cash: {
      open: Boolean(openRegister),
      openedAt: openRegister ? openRegister.openedAt.toISOString() : null,
      todaySales: sumSales(todaySalesList),
      todayReceived: round2(
        sumSales(todaySalesList) + paymentsToday.reduce((s, p) => s + p.amount, 0)
      ),
      todayByMethod,
      last7Sales: sumSales(sales30.filter((s) => s.createdAt >= since7)),
      last30Sales: sumSales(sales30),
      recentSales: recentSales.map((s) => ({
        code: s.number,
        total: round2(s.total),
        method: s.paymentMethod,
        createdAt: s.createdAt.toISOString(),
      })),
      recentMovements: recentMovements.map((m) => ({
        type: m.type,
        method: m.method,
        amount: round2(m.amount),
        notes: (m.notes || "").slice(0, 160),
        createdAt: m.createdAt.toISOString(),
      })),
    },
    stock: {
      totalProducts: activeStock.length,
      lowCount: activeStock.filter((p) => p.stock <= p.minStock).length,
      items: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        stock: p.stock,
        minStock: p.minStock,
        price: round2(p.salePrice),
      })),
    },
    reports: buildOwnerReports({
      now,
      sales: reportSales.map((v) => ({
        total: v.total,
        paymentMethod: v.paymentMethod,
        createdAt: v.createdAt,
        sellerName: v.user?.name || "Sem vendedor",
        commissionPercent: v.user?.commissionPercent || 0,
      })),
      receipts: reportReceipts,
      orders: reportOrders.map((os) => ({
        status: os.status,
        total: os.total,
        balance: os.total - os.payments.reduce((sum, p) => sum + p.amount, 0),
        createdAt: os.createdAt,
        deliveredAt: os.deliveredAt,
        startedAt: os.startedAt,
        finishedAt: os.finishedAt,
        forecastAt: os.estimatedReadyAt,
      })),
      products: reportProducts,
      soldItems,
      payables: payables.map((p) => ({
        description: p.description,
        amount: Math.max(0, p.amount - p.paidAmount),
        dueDate: p.dueDate,
        supplierName: p.supplier?.name || "",
      })),
      openSalesTotal: openSales._sum.total || 0,
      salesTruncated: reportSales.length > MAX_REPORT_SALES,
      receiptsTruncated: reportReceipts.length > MAX_REPORT_RECEIPTS,
    }),
    syncedAt: now.toISOString(),
  };
}

// ---- Chamada à Edge Function -------------------------------------------------
async function syncOwnerSnapshot(): Promise<boolean> {
  const license = getActivatedLicense();
  if (!license) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const snapshot = await buildSnapshot();
    const res = await fetch(ownerApiUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: ownerPublishableKey(),
      },
      body: JSON.stringify({
        action: "sync",
        licenseKey: license.key,
        deviceHash: deviceHash(),
        snapshot,
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (data?.ok === true) {
      writeOwnerSyncState({ lastSyncAt: new Date().toISOString(), lastError: "" });
      return true;
    }
    writeOwnerSyncState({
      lastError: String(data?.reason || `http_${res.status}`),
    });
    return false;
  } catch {
    writeOwnerSyncState({ lastError: "network" });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// ---- Gatilhos ------------------------------------------------------------------
let syncInFlight = false;
let lastSyncStartedAt = 0;
let periodicTimer: ReturnType<typeof setInterval> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function runSync() {
  if (syncInFlight || !getActivatedLicense() || !hasCompletoPlan()) return;
  syncInFlight = true;
  lastSyncStartedAt = Date.now();
  void syncOwnerSnapshot().finally(() => {
    syncInFlight = false;
  });
}

function ensurePeriodic() {
  if (periodicTimer) return;
  periodicTimer = setInterval(() => {
    // Com o programa aberto, mantém o painel fresco a cada 2 minutos.
    if (Date.now() - lastSyncStartedAt >= PERIODIC_MS - 5_000) runSync();
  }, PERIODIC_MS);
  // Não segura o processo aberto só por causa do painel.
  (periodicTimer as { unref?: () => void }).unref?.();
}

/**
 * Espelha o snapshot da loja ao usar o programa (chamado no layout, junto
 * do maybeSyncTrackingOnOpen) e arma a repetição de 2 minutos. Trava de
 * 2 minutos entre sincronizações; roda em segundo plano e nunca quebra a
 * navegação.
 */
export function maybeSyncOwnerOnOpen(force = false) {
  if (!getActivatedLicense() || !hasCompletoPlan()) return;
  ensurePeriodic();
  if (!force && Date.now() - lastSyncStartedAt < PERIODIC_MS) return;
  runSync();
}

/**
 * Agenda uma sincronização do painel em segundo plano (debounce de 5s
 * para juntar mudanças seguidas). Chamado nos mesmos pontos do
 * queueTrackingSync. Nunca lança e nunca bloqueia quem chamou.
 */
export function queueOwnerSync() {
  if (!getActivatedLicense() || !hasCompletoPlan()) return;
  ensurePeriodic();
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    runSync();
  }, DEBOUNCE_MS);
  (debounceTimer as { unref?: () => void }).unref?.();
}
