// Painel do dono do Assistec System.
//
// Roda no projeto Supabase SEPARADO dos dados das lojas (Assistec-Nuvem),
// igual ao cloud-backup (Fase A) e ao tracking (Fase B). O programa
// desktop espelha aqui um snapshot resumido da loja (OS abertas/recentes
// com cliente/total/saldo, resumo de caixa e estoque sem custo) e o dono
// consulta pelo navegador entrando com a chave de licença.
//
// Ações (POST JSON, header apikey = publishable do Assistec-Nuvem):
// - { action: "sync", licenseKey, deviceHash, snapshot: {...} }
//     Autenticada: assinatura Ed25519 da chave + confirmação no servidor
//     de licenças de que ela está ativa NESTE aparelho (mesmo padrão do
//     tracking/cloud-backup). Grava o snapshot sanitizado daquela loja.
// - { action: "login", licenseKey }
//     Valida a chave no servidor de licenças (action panel_validate:
//     assinatura + status, SEM deviceHash, sem criar ativação) e exige
//     que a loja já tenha sincronizado alguma vez. Devolve sessão curta
//     (4h) assinada com HMAC usando segredo do servidor; o payload da
//     sessão só tem licenseId + expiração — a chave crua nunca é guardada
//     nem volta para o navegador. Rate limit por hash da chave + IP e
//     por IP (tabela owner_login_attempts).
// - { action: "dashboard", session }
//     Devolve o snapshot somente da licença da sessão. Sessão inválida
//     ou expirada: 401 reason session_expired.
//
// Fase 1 do painel vivo (27/12/2026) — login do dono + relatórios:
// - { action: "account_register", licenseKey, deviceHash, email, password }
//     Criado a partir do app (ADMIN local, licença+aparelho provados).
//     Guarda só o hash PBKDF2 da senha DO PAINEL — a senha/hash local de
//     funcionário nunca sobe. Trocar email/senha derruba as sessões.
// - { action: "account_status" | "account_revoke_sessions", licenseKey,
//     deviceHash } — estado da conta / derrubar sessões, a partir do app.
// - { action: "login_email", email, password }
//     Erro genérico (não revela se o email existe), rate limit por
//     email+IP e por IP, verificação com tempo constante (dummy quando
//     a conta não existe).
// - { action: "account_reset_with_key", licenseKey, email?, password }
//     Recuperação pela chave de ativação (quem tem a chave já entra no
//     painel; definir senha nova não dá poder novo). Derruba sessões.
// - { action: "logout", session } — revoga a sessão no servidor.
// Sessões novas são opacas (só o hash do token fica no banco), curtas
// (4h) e revogáveis; sessões HMAC antigas valem até expirar (compat).
// Papel nesta fase: só "dono" (coluna pronta para funcionário liberado
// pelo dono numa fase seguinte). Login/acesso geram trilha de auditoria
// (owner_audit_log, sem email cru nem segredo).
//
// O snapshot é sanitizado com whitelist antes de gravar e de novo na
// saída: sem foto, sem CPF/documento, sem IMEI/série, sem senha do
// aparelho, sem defeito e sem custo de produto. As tabelas owner_shops e
// owner_login_attempts têm RLS ligada e nenhuma policy: acesso só por
// esta função com a chave secret.
//
// verify_jwt fica desligado no deploy (publishable não é JWT), igual às
// funções license, cloud-backup e tracking.

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnKgjeDQer/bWBu9k0Fr5SYNp/JnlQwr3heW5+ebw15o=
-----END PUBLIC KEY-----`;

// Servidor de licenças (projeto Assistec-Licenças). A publishable abaixo é
// pública (já vai embutida no programa); ela só filtra tráfego genérico —
// quem autentica é a assinatura da chave + o registro no servidor.
const LICENSE_API_URL =
  "https://jsaefyblivvfbevnsasr.supabase.co/functions/v1/license";
const LICENSE_API_PUBLISHABLE_KEY =
  "sb_publishable_Aew95jJDP0ZpeU9kBvlSxQ_aHmIf3Z6";

const DEVICE_HASH_RE = /^[0-9a-f]{64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ORDERS = 500;
const MAX_STOCK_ITEMS = 1000;
const MAX_RECENT = 50;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;
// Login: no máximo 20 tentativas por chave+IP e 60 por IP a cada 15 min.
const LOGIN_LIMIT_KEY_IP = 20;
const LOGIN_LIMIT_IP = 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_REPORT_ROWS = 2000;
const MAX_TOP_SOLD = 10;
const MAX_UPCOMING_PAYABLES = 20;
// Senha do painel: PBKDF2-HMAC-SHA256, 600 mil iterações (OWASP), sal
// aleatório de 16 bytes por conta. Formato guardado:
// pbkdf2-sha256$<iter>$<sal b64url>$<hash b64url>.
const PBKDF2_ITERATIONS = 600_000;
const PANEL_PASSWORD_MIN = 10;
const PANEL_PASSWORD_MAX = 128;

const OS_STATUSES = new Set([
  "ABERTA",
  "TRIAGEM",
  "DIAGNOSTICO",
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_PECA",
  "EM_REPARO",
  "CONTROLE_QUALIDADE",
  "PRONTA",
  "ENTREGUE",
  "GARANTIA",
  "CANCELADA",
]);

const PAYMENT_METHODS = new Set([
  "PIX",
  "DINHEIRO",
  "CREDITO",
  "DEBITO",
  "BOLETO",
  "TRANSFERENCIA",
  "EM_ABERTO",
  "OUTRO",
]);

const MOVEMENT_TYPES = new Set([
  "SANGRIA",
  "SUPRIMENTO",
  "ENTRADA",
  "SAIDA",
  "PAGAMENTO",
  "OUTRO",
]);

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

type LicensePayload = {
  v: number;
  id?: string;
  n: string;
  p: string;
  i: string;
  e: string | null;
};

// Plano assinado na chave (payload.p): "essencial" não usa nuvem;
// "completo" e planos antigos (vitalicia/assinatura/meses) usam —
// compatibilidade com chaves emitidas antes dos planos (27/12/2026).
function isEssencialPlan(payload: LicensePayload): boolean {
  const normalized = String(payload.p || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return normalized.includes("essencial");
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

// CORS restrito às origens reais do produto. Quem chama de navegador é
// a página do painel do administrador (login/dashboard); o programa desktop e as chamadas servidor->servidor
// não mandam Origin e não são afetados (CORS não é autenticação: quem
// autentica é a assinatura da licença/sessão, conferida no servidor).
const ALLOWED_ORIGINS = new Set([
  "https://painel.assistecsystem.com.br",
  "https://assistec-painel-dono.netlify.app",
]);

function withCors(req: Request, res: Response): Response {
  const origin = req.headers.get("origin");
  const headers = new Headers(res.headers);
  if (origin) {
    headers.set("Vary", "Origin");
    if (ALLOWED_ORIGINS.has(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "apikey, authorization, content-type");
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Max-Age", "86400");
    }
  }
  return new Response(res.body, { status: res.status, headers });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function envJsonDefault(name: string): string | null {
  const raw = Deno.env.get(name);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.default === "string") {
      return parsed.default;
    }
  } catch {
    return raw;
  }
  return null;
}

function expectedPublishableKey(): string | null {
  return envJsonDefault("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || null;
}

function secretKey(): string | null {
  return envJsonDefault("SUPABASE_SECRET_KEYS") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || null;
}

function base32Decode(text: string): Uint8Array | null {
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
  return new Uint8Array(out);
}

function pemToBytes(pem: string): Uint8Array {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let publicKeyPromise: Promise<CryptoKey> | null = null;
function publicKey(): Promise<CryptoKey> {
  publicKeyPromise ??= crypto.subtle.importKey(
    "spki",
    pemToBytes(PUBLIC_KEY_PEM),
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  return publicKeyPromise;
}

function normalizeKeyBody(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/^\s*AST1-?/, "")
    .replace(/[^A-Z2-7]/g, "");
}

async function parseAndVerifyKey(
  raw: string,
): Promise<{ ok: true; payload: LicensePayload } | { ok: false }> {
  const buf = base32Decode(normalizeKeyBody(raw));
  if (!buf || buf.length < 2 + 64) return { ok: false };
  const payloadLen = (buf[0] << 8) | buf[1];
  if (buf.length !== 2 + payloadLen + 64) return { ok: false };
  const payloadBytes = buf.subarray(2, 2 + payloadLen);
  const signature = buf.subarray(2 + payloadLen);
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      { name: "Ed25519" },
      await publicKey(),
      signature,
      payloadBytes,
    );
  } catch (err) {
    console.error("Ed25519 verify failed", err);
    return { ok: false };
  }
  if (!valid) return { ok: false };
  try {
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as LicensePayload;
    // Painel do dono exige chave v2 (com id único): é o id que separa os
    // dados de cada loja na tabela.
    if (!UUID_RE.test(payload.id || "") || typeof payload.n !== "string" || !payload.n) {
      return { ok: false };
    }
    if (payload.e !== null && !/^\d{4}-\d{2}-\d{2}$/.test(payload.e || "")) {
      return { ok: false };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false };
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- Servidor de licenças ---------------------------------------------------
async function callLicenseApi(
  body: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const res = await fetch(LICENSE_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: LICENSE_API_PUBLISHABLE_KEY,
    },
    body: JSON.stringify(body),
  });
  return await res.json().catch(() => null) as Record<string, unknown> | null;
}

// Sync: chave ativa NESTE aparelho (mesma regra de 1 PC por chave).
async function confirmLicenseActive(
  rawKey: string,
  deviceHash: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const data = await callLicenseApi({
    action: "validate",
    key: rawKey,
    device_hash: deviceHash,
  });
  if (data && data.ok === true) return { ok: true };
  const reason = data && typeof data.reason === "string" ? data.reason : "server_error";
  return { ok: false, reason };
}

// Login: assinatura + status no banco de licenças, sem deviceHash e sem
// criar ativação (action panel_validate da função license).
async function panelValidateLicense(
  rawKey: string,
): Promise<{ ok: true; licenseId: string } | { ok: false; reason: string }> {
  const data = await callLicenseApi({ action: "panel_validate", key: rawKey });
  if (data && data.ok === true && UUID_RE.test(String(data.license_id || ""))) {
    return { ok: true, licenseId: String(data.license_id).toLowerCase() };
  }
  const reason = data && typeof data.reason === "string" ? data.reason : "server_error";
  return { ok: false, reason };
}

// Dashboard: reconfere o status da licença no servidor de licenças a
// cada chamada, para licença revogada/vencida derrubar a sessão já
// emitida sem esperar o TTL. "unknown" (servidor fora do ar, rate limit)
// não derruba ninguém: o dashboard responde erro temporário e a página
// tenta de novo na atualização seguinte.
async function panelLicenseStatus(
  licenseId: string,
): Promise<"ok" | "revoked" | "unknown"> {
  try {
    const data = await callLicenseApi({
      action: "panel_status",
      license_id: licenseId,
    });
    if (data && data.ok === true) return "ok";
    const reason = data && typeof data.reason === "string" ? data.reason : "";
    if (reason === "revoked" || reason === "expired" || reason === "not_found") {
      return "revoked";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

// ---- Tabelas do painel (PostgREST, só com a chave secret) -------------------
function restHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const secret = secretKey() || "";
  const headers: Record<string, string> = { apikey: secret, ...extra };
  if (!secret.startsWith("sb_secret_")) headers.Authorization = `Bearer ${secret}`;
  return headers;
}

async function restFetch(path: string, init: RequestInit): Promise<Response> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl || !secretKey()) throw new Error("Supabase server secrets are not configured");
  return fetch(`${baseUrl}/rest/v1/${path}`, {
    ...init,
    headers: restHeaders((init.headers as Record<string, string>) || {}),
  });
}

// ---- Sessão antiga assinada (HMAC, só verificação) --------------------------
// Sessões novas são opacas e revogáveis (createPanelSession); o HMAC só
// verifica sessões emitidas antes da Fase 1 até expirarem. A chave deriva da chave secret do servidor (que só existe nos
// secrets injetados pelo Supabase), com separação de domínio. O payload
// só carrega licenseId + expiração.
let sessionKeyPromise: Promise<CryptoKey> | null = null;
function sessionKey(): Promise<CryptoKey> {
  sessionKeyPromise ??= (async () => {
    const secret = secretKey();
    if (!secret) throw new Error("Supabase server secrets are not configured");
    const material = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`assistec-owner-panel-session-v1:${secret}`),
    );
    return crypto.subtle.importKey(
      "raw",
      material,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
  })();
  return sessionKeyPromise;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function verifySession(session: unknown): Promise<string | null> {
  if (typeof session !== "string" || session.length > 512) return null;
  const [payload, signature, ...rest] = session.split(".");
  if (!payload || !signature || rest.length > 0) return null;
  const signatureBytes = base64UrlDecode(signature);
  const payloadBytes = base64UrlDecode(payload);
  if (!signatureBytes || !payloadBytes) return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      await sessionKey(),
      signatureBytes,
      new TextEncoder().encode(payload),
    );
  } catch {
    return null;
  }
  if (!valid) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<
      string,
      unknown
    >;
    if (!UUID_RE.test(String(data.lid || ""))) return null;
    if (typeof data.exp !== "number" || data.exp <= Date.now()) return null;
    return String(data.lid).toLowerCase();
  } catch {
    return null;
  }
}

// ---- Sanitização do snapshot (whitelist) ------------------------------------
function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanPhone(value: unknown): string {
  return cleanText(value, 24).replace(/[^\d+()\- ]/g, "");
}

function cleanIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function cleanMoney(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.max(-10_000_000, Math.min(10_000_000, n));
  return Math.round(clamped * 100) / 100;
}

function cleanQty(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  const clamped = Math.max(-1_000_000, Math.min(1_000_000, n));
  return Math.round(clamped * 1000) / 1000;
}

function cleanCount(value: unknown, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function cleanMethod(value: unknown): string {
  const m = typeof value === "string" ? value.trim().toUpperCase() : "";
  return PAYMENT_METHODS.has(m) ? m : "OUTRO";
}

type Snapshot = ReturnType<typeof sanitizeSnapshot>;

function sanitizeSnapshot(raw: unknown): {
  shop: { name: string; phone: string };
  orders: Array<Record<string, unknown>>;
  cash: Record<string, unknown>;
  stock: Record<string, unknown>;
  reports: Record<string, unknown> | null;
  syncedAt: string;
} | null {
  const s = asRecord(raw);
  if (Object.keys(s).length === 0) return null;

  const shopRaw = asRecord(s.shop);
  const shop = {
    name: cleanText(shopRaw.name, 120) || "Minha oficina",
    phone: cleanPhone(shopRaw.phone),
  };

  const rawOrders = Array.isArray(s.orders) ? s.orders.slice(0, MAX_ORDERS) : [];
  const orders: Array<Record<string, unknown>> = [];
  for (const item of rawOrders) {
    const o = asRecord(item);
    const status = typeof o.status === "string" ? o.status.trim().toUpperCase() : "";
    const code = cleanText(o.code, 32);
    if (!code || !OS_STATUSES.has(status)) continue;
    orders.push({
      id: cleanText(o.id, 64),
      code,
      status,
      customerName: cleanText(o.customerName, 120),
      deviceLabel: cleanText(o.deviceLabel, 120),
      total: cleanMoney(o.total),
      balance: cleanMoney(o.balance),
      forecastAt: cleanIsoDate(o.forecastAt),
      createdAt: cleanIsoDate(o.createdAt),
      updatedAt: cleanIsoDate(o.updatedAt),
    });
  }

  const cashRaw = asRecord(s.cash);
  const byMethodRaw = asRecord(cashRaw.todayByMethod);
  const todayByMethod: Record<string, number> = {};
  for (const [method, value] of Object.entries(byMethodRaw)) {
    const m = method.trim().toUpperCase();
    if (PAYMENT_METHODS.has(m)) todayByMethod[m] = cleanMoney(value);
  }
  const recentSales = (Array.isArray(cashRaw.recentSales) ? cashRaw.recentSales : [])
    .slice(0, MAX_RECENT)
    .map((item) => {
      const v = asRecord(item);
      return {
        code: cleanText(v.code, 32),
        total: cleanMoney(v.total),
        method: cleanMethod(v.method),
        createdAt: cleanIsoDate(v.createdAt),
      };
    })
    .filter((v) => v.code);
  const recentMovements = (Array.isArray(cashRaw.recentMovements) ? cashRaw.recentMovements : [])
    .slice(0, MAX_RECENT)
    .map((item) => {
      const v = asRecord(item);
      const type = typeof v.type === "string" ? v.type.trim().toUpperCase() : "";
      return {
        type: MOVEMENT_TYPES.has(type) ? type : "OUTRO",
        method: cleanMethod(v.method),
        amount: cleanMoney(v.amount),
        notes: cleanText(v.notes, 160),
        createdAt: cleanIsoDate(v.createdAt),
      };
    });
  const cash = {
    open: cashRaw.open === true,
    openedAt: cleanIsoDate(cashRaw.openedAt),
    todaySales: cleanMoney(cashRaw.todaySales),
    todayReceived: cleanMoney(cashRaw.todayReceived),
    todayByMethod,
    last7Sales: cleanMoney(cashRaw.last7Sales),
    last30Sales: cleanMoney(cashRaw.last30Sales),
    recentSales,
    recentMovements,
  };

  const stockRaw = asRecord(s.stock);
  const items = (Array.isArray(stockRaw.items) ? stockRaw.items : [])
    .slice(0, MAX_STOCK_ITEMS)
    .map((item) => {
      const p = asRecord(item);
      return {
        id: cleanText(p.id, 64),
        name: cleanText(p.name, 160),
        sku: cleanText(p.sku, 64),
        stock: cleanQty(p.stock),
        minStock: cleanQty(p.minStock),
        // Só preço de venda; custo nunca sobe nesta base.
        price: cleanMoney(p.price),
      };
    })
    .filter((p) => p.name);
  const stock = {
    totalProducts: cleanCount(stockRaw.totalProducts, 1_000_000),
    lowCount: cleanCount(stockRaw.lowCount, 1_000_000),
    items,
  };

  return {
    shop,
    orders,
    cash,
    stock,
    reports: sanitizeReports(s.reports),
    syncedAt: cleanIsoDate(s.syncedAt) || new Date().toISOString(),
  };
}


function cleanDayKey(value: unknown): string {
  if (typeof value !== "string") return "";
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

function cleanPercent(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, Math.min(100, n)) * 100) / 100;
}

// Relatórios Fase 1: whitelist igual ao resto do snapshot. Sem custo,
// sem senha/hash, sem foto, sem CPF/IMEI/defeito — mesmo que o app (ou um
// cliente adulterado) mande campos a mais, eles não são gravados nem
// devolvidos.
function sanitizeReports(raw: unknown): Record<string, unknown> | null {
  const r = asRecord(raw);
  if (Object.keys(r).length === 0) return null;
  const sales = (Array.isArray(r.sales) ? r.sales : [])
    .slice(0, MAX_REPORT_ROWS)
    .map((item) => {
      const v = asRecord(item);
      return {
        date: cleanDayKey(v.date),
        total: cleanMoney(v.total),
        method: cleanMethod(v.method),
        seller: cleanText(v.seller, 80),
        commissionPercent: cleanPercent(v.commissionPercent),
      };
    })
    .filter((v) => v.date);
  const receipts = (Array.isArray(r.receipts) ? r.receipts : [])
    .slice(0, MAX_REPORT_ROWS)
    .map((item) => {
      const v = asRecord(item);
      return {
        date: cleanDayKey(v.date),
        total: cleanMoney(v.total),
        method: cleanMethod(v.method),
      };
    })
    .filter((v) => v.date);
  const osRaw = asRecord(r.os);
  const byStatus = (Array.isArray(osRaw.byStatus) ? osRaw.byStatus : [])
    .slice(0, 20)
    .map((item) => {
      const v = asRecord(item);
      const status = typeof v.status === "string" ? v.status.trim().toUpperCase() : "";
      return {
        status,
        count: cleanCount(v.count, 1_000_000),
        total: cleanMoney(v.total),
        balance: cleanMoney(v.balance),
      };
    })
    .filter((v) => OS_STATUSES.has(v.status));
  const daily = (Array.isArray(osRaw.daily) ? osRaw.daily : [])
    .slice(0, 120)
    .map((item) => {
      const v = asRecord(item);
      return {
        date: cleanDayKey(v.date),
        opened: cleanCount(v.opened, 1_000_000),
        delivered: cleanCount(v.delivered, 1_000_000),
      };
    })
    .filter((v) => v.date);
  const avgRaw = typeof osRaw.avgRepairHours === "number" ? osRaw.avgRepairHours : null;
  const os = {
    byStatus,
    openCount: cleanCount(osRaw.openCount, 1_000_000),
    readyCount: cleanCount(osRaw.readyCount, 1_000_000),
    lateCount: cleanCount(osRaw.lateCount, 1_000_000),
    openedInPeriod: cleanCount(osRaw.openedInPeriod, 1_000_000),
    deliveredInPeriod: cleanCount(osRaw.deliveredInPeriod, 1_000_000),
    avgRepairHours:
      avgRaw !== null && Number.isFinite(avgRaw)
        ? Math.round(Math.max(0, Math.min(100_000, avgRaw)) * 100) / 100
        : null,
    avgRepairCount: cleanCount(osRaw.avgRepairCount, 1_000_000),
    daily,
  };
  const stockRaw = asRecord(r.stock);
  const topSold = (Array.isArray(stockRaw.topSold) ? stockRaw.topSold : [])
    .slice(0, MAX_TOP_SOLD)
    .map((item) => {
      const v = asRecord(item);
      return {
        name: cleanText(v.name, 120),
        qty: cleanQty(v.qty),
        total: cleanMoney(v.total),
      };
    })
    .filter((v) => v.name);
  const stock = {
    // Valor a preço de venda; custo nunca sobe.
    retailValue: cleanMoney(stockRaw.retailValue),
    units: cleanQty(stockRaw.units),
    totalProducts: cleanCount(stockRaw.totalProducts, 1_000_000),
    lowCount: cleanCount(stockRaw.lowCount, 1_000_000),
    outCount: cleanCount(stockRaw.outCount, 1_000_000),
    soldQtyInPeriod: cleanQty(stockRaw.soldQtyInPeriod),
    topSold,
  };
  const finRaw = asRecord(r.finance);
  const upcomingPayables = (Array.isArray(finRaw.upcomingPayables)
    ? finRaw.upcomingPayables
    : [])
    .slice(0, MAX_UPCOMING_PAYABLES)
    .map((item) => {
      const v = asRecord(item);
      return {
        description: cleanText(v.description, 120),
        supplier: cleanText(v.supplier, 80),
        amount: cleanMoney(v.amount),
        dueDate: cleanIsoDate(v.dueDate),
        overdue: v.overdue === true,
      };
    })
    .filter((v) => v.description && v.dueDate);
  const finance = {
    receivableOrders: cleanMoney(finRaw.receivableOrders),
    receivableOpenSales: cleanMoney(finRaw.receivableOpenSales),
    receivableTotal: cleanMoney(finRaw.receivableTotal),
    payableOpen: cleanMoney(finRaw.payableOpen),
    payableOverdue: cleanMoney(finRaw.payableOverdue),
    payableNext30: cleanMoney(finRaw.payableNext30),
    upcomingPayables,
  };
  return {
    periodDays: cleanCount(r.periodDays, 366) || 90,
    sales,
    receipts,
    salesTruncated: r.salesTruncated === true,
    receiptsTruncated: r.receiptsTruncated === true,
    os,
    stock,
    finance,
  };
}

// ---- Rate limit do login ------------------------------------------------------
function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return first || req.headers.get("cf-connecting-ip") || "unknown";
}

async function ipRateKey(prefix: string, req: Request): Promise<string> {
  // IP nunca vai cru para a tabela de rate limit: só o hash.
  return `${prefix}:ip:${(await sha256Hex(`ip:${clientIp(req)}`)).slice(0, 32)}`;
}

async function rateCheck(attemptKey: string, limit: number): Promise<boolean> {
  const res = await restFetch("rpc/owner_login_rate_check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_attempt_key: attemptKey,
      p_limit: limit,
      p_window_seconds: LOGIN_WINDOW_SECONDS,
    }),
  });
  if (!res.ok) throw new Error(`rate check failed ${res.status}`);
  return (await res.json().catch(() => false)) === true;
}

async function loginRateAllowed(req: Request, rawKey: string): Promise<boolean> {
  const ip = clientIp(req);
  const keyHash = await sha256Hex(`AST1-${normalizeKeyBody(rawKey)}`);
  const [byKeyIp, byIp] = await Promise.all([
    rateCheck(`key:${keyHash}:${ip}`, LOGIN_LIMIT_KEY_IP),
    rateCheck(`ip:${ip}`, LOGIN_LIMIT_IP),
  ]);
  return byKeyIp && byIp;
}

// Rate limit persistente (tabela edge_rate_limits, migration
// 20261223-assistec-nuvem-rate-limit.sql). Erro na checagem propaga e a
// chamada é recusada (fail-closed): melhor recusar por minutos do que
// liberar abuso sem teto. Limites generosos para o uso legítimo da loja.
async function rateAllowed(
  rateKey: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const res = await restFetch("rpc/edge_rate_check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_rate_key: rateKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    }),
  });
  if (!res.ok) throw new Error(`rate check failed ${res.status}`);
  return (await res.json().catch(() => false)) === true;
}

function rateLimited(): Response {
  return json({ ok: false, reason: "rate_limited" }, 429);
}

// ---- Conta do dono, sessões revogáveis e auditoria (Fase 1) -----------------
function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function isValidEmail(email: string): boolean {
  return (
    email.length >= 5 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  );
}

function isStrongPanelPassword(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length >= PANEL_PASSWORD_MIN &&
    password.length <= PANEL_PASSWORD_MAX &&
    /[a-zA-Z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hashPanelPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${base64UrlEncode(salt)}$${base64UrlEncode(hash)}`;
}

function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyPanelPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 2_000_000) {
    return false;
  }
  const salt = base64UrlDecode(parts[2]);
  const expected = base64UrlDecode(parts[3]);
  if (!salt || !expected || expected.length !== 32) return false;
  const actual = await pbkdf2(password, salt, iterations);
  return constantTimeBytesEqual(actual, expected);
}

// Conta inexistente também paga o custo do PBKDF2: o tempo de resposta
// não revela se o email existe.
async function dummyPasswordVerify(password: string): Promise<void> {
  await pbkdf2(password || "x", new Uint8Array(16), PBKDF2_ITERATIONS);
}

// Trilha de auditoria: evento + loja + hash do email/IP. Nunca email cru,
// senha, chave ou token. Best-effort: falha de auditoria não tranca o
// dono para fora (o erro fica no log da função).
async function audit(
  req: Request,
  event: string,
  licenseId: string | null,
  email: string,
  loginMethod: string,
): Promise<void> {
  try {
    const res = await restFetch("owner_audit_log", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        license_id: licenseId,
        event,
        login_method: loginMethod || null,
        email_hash: email ? await sha256Hex(`email:${email}`) : null,
        ip_hash: (await sha256Hex(`ip:${clientIp(req)}`)).slice(0, 32),
      }),
    });
    if (!res.ok) console.error("owner audit failed", res.status);
  } catch (err) {
    console.error("owner audit failed", err);
  }
}

type OwnerAccount = {
  license_id: string;
  email: string;
  password_hash: string;
  role: string;
  active: boolean;
  plan: string;
  updated_at: string;
};

const ACCOUNT_SELECT = "license_id,email,password_hash,role,active,plan,updated_at";

async function getAccountByLicense(licenseId: string): Promise<OwnerAccount | null> {
  const res = await restFetch(
    `owner_accounts?license_id=eq.${licenseId}&select=${ACCOUNT_SELECT}&limit=1`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner account lookup failed ${res.status}`);
  const rows = await res.json() as OwnerAccount[];
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function getAccountsByEmail(email: string): Promise<OwnerAccount[]> {
  const res = await restFetch(
    `owner_accounts?email=eq.${encodeURIComponent(email)}&select=${ACCOUNT_SELECT}&limit=5`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner account lookup failed ${res.status}`);
  const rows = await res.json() as OwnerAccount[];
  return Array.isArray(rows) ? rows : [];
}

async function upsertAccount(
  licenseId: string,
  email: string,
  passwordHash: string,
  plan: string,
): Promise<void> {
  const res = await restFetch("owner_accounts?on_conflict=license_id", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      license_id: licenseId,
      email,
      password_hash: passwordHash,
      role: "dono",
      active: true,
      plan,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`owner account save failed ${res.status}`);
}

// Sessão opaca: o navegador guarda o token; o banco guarda só o hash.
// Revogar = marcar revoked_at (logout, troca de senha, botão no app).
async function createPanelSession(
  req: Request,
  licenseId: string,
  role: string,
  loginMethod: string,
): Promise<{ session: string; expiresAt: string }> {
  const token = `ps1.${base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)))}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const res = await restFetch("owner_sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      token_hash: await sha256Hex(token),
      license_id: licenseId,
      role,
      login_method: loginMethod,
      expires_at: expiresAt,
      ip_hash: (await sha256Hex(`ip:${clientIp(req)}`)).slice(0, 32),
    }),
  });
  if (!res.ok) throw new Error(`owner session create failed ${res.status}`);
  return { session: token, expiresAt };
}

type ResolvedSession = {
  licenseId: string;
  role: string;
  loginMethod: string;
  sessionId: string | null; // null = sessão HMAC antiga (sem revogação)
};

async function resolveSession(session: unknown): Promise<ResolvedSession | null> {
  if (typeof session === "string" && session.startsWith("ps1.")) {
    if (session.length > 128) return null;
    const tokenHash = await sha256Hex(session);
    const res = await restFetch(
      `owner_sessions?token_hash=eq.${tokenHash}&select=id,license_id,role,login_method,expires_at,revoked_at&limit=1`,
      { method: "GET" },
    );
    if (!res.ok) throw new Error(`owner session lookup failed ${res.status}`);
    const rows = await res.json() as Array<Record<string, unknown>>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0];
    if (row.revoked_at) return null;
    const exp = typeof row.expires_at === "string" ? new Date(row.expires_at).getTime() : 0;
    if (!exp || exp <= Date.now()) return null;
    if (!UUID_RE.test(String(row.license_id || ""))) return null;
    return {
      licenseId: String(row.license_id).toLowerCase(),
      role: typeof row.role === "string" ? row.role : "dono",
      loginMethod: typeof row.login_method === "string" ? row.login_method : "email",
      sessionId: typeof row.id === "string" ? row.id : null,
    };
  }
  // Compatibilidade: sessão HMAC emitida antes da Fase 1 vale até expirar
  // (máx. 4h); o próximo login já nasce revogável.
  const licenseId = await verifySession(session);
  if (!licenseId) return null;
  return { licenseId, role: "dono", loginMethod: "chave", sessionId: null };
}

async function revokeAllSessions(licenseId: string): Promise<void> {
  const res = await restFetch(
    `owner_sessions?license_id=eq.${licenseId}&revoked_at=is.null`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ revoked_at: new Date().toISOString() }),
    },
  );
  if (!res.ok) throw new Error(`owner session revoke failed ${res.status}`);
}

async function shopNameFor(licenseId: string): Promise<string | null> {
  const res = await restFetch(
    `owner_shops?license_id=eq.${licenseId}&select=shop_name&limit=1`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner shop lookup failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return cleanText(rows[0].shop_name, 120) || "Minha oficina";
}

// Prova do app da loja: chave assinada + ativada NESTE aparelho + plano
// Completo. É a mesma prova do sync do espelho.
async function authorizeShopDevice(
  body: Record<string, unknown>,
): Promise<
  | { ok: true; licenseId: string; payload: LicensePayload }
  | { ok: false; response: Response }
> {
  const deviceHash = typeof body.deviceHash === "string"
    ? body.deviceHash.toLowerCase()
    : "";
  if (!DEVICE_HASH_RE.test(deviceHash)) {
    return { ok: false, response: json({ ok: false, reason: "invalid_device" }, 400) };
  }
  if (typeof body.licenseKey !== "string" || body.licenseKey.length > 4096) {
    return { ok: false, response: json({ ok: false, reason: "invalid_key" }, 401) };
  }
  const parsed = await parseAndVerifyKey(body.licenseKey);
  if (!parsed.ok) {
    return { ok: false, response: json({ ok: false, reason: "invalid_key" }, 401) };
  }
  if (isEssencialPlan(parsed.payload)) {
    return {
      ok: false,
      response: json(
        {
          ok: false,
          reason: "plan_essencial",
          message: "O painel do administrador faz parte do plano Completo (R$ 79,90/mês).",
        },
        403,
      ),
    };
  }
  const active = await confirmLicenseActive(body.licenseKey, deviceHash);
  if (!active.ok) {
    return { ok: false, response: json({ ok: false, reason: active.reason }, 403) };
  }
  return {
    ok: true,
    licenseId: (parsed.payload.id as string).toLowerCase(),
    payload: parsed.payload,
  };
}


// ---- Ações --------------------------------------------------------------------
// Conta do dono criada/atualizada a partir do app da loja (ADMIN local).
async function handleAccountRegister(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!(await rateAllowed(await ipRateKey("owner_account", req), 120, 3600))) {
    return rateLimited();
  }
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return json({ ok: false, reason: "invalid_email" }, 400);
  }
  if (!isStrongPanelPassword(body.password)) {
    return json({ ok: false, reason: "weak_password" }, 400);
  }
  const auth = await authorizeShopDevice(body);
  if (!auth.ok) return auth.response;
  if (!(await rateAllowed(`owner_account:license:${auth.licenseId}`, 30, 3600))) {
    return rateLimited();
  }
  const existing = await getAccountByLicense(auth.licenseId);
  await upsertAccount(
    auth.licenseId,
    email,
    await hashPanelPassword(body.password),
    String(auth.payload.p || "completo"),
  );
  // Trocar email/senha derruba quem estava dentro do painel.
  await revokeAllSessions(auth.licenseId);
  await audit(
    req,
    existing ? "account_updated" : "account_created",
    auth.licenseId,
    email,
    "app",
  );
  return json({ ok: true, email });
}

async function handleAccountStatus(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!(await rateAllowed(await ipRateKey("owner_account", req), 120, 3600))) {
    return rateLimited();
  }
  const auth = await authorizeShopDevice(body);
  if (!auth.ok) return auth.response;
  const account = await getAccountByLicense(auth.licenseId);
  return json({
    ok: true,
    registered: Boolean(account),
    email: account ? account.email : "",
    role: account ? account.role : "dono",
  });
}

// Derruba todas as sessões: pelo app (licença+aparelho) ou pelo próprio
// painel (sessão do dono). Funcionário (fase futura) não derruba ninguém.
async function handleRevokeSessions(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  let licenseId: string | null = null;
  if (typeof body.session === "string" && body.session) {
    const resolved = await resolveSession(body.session);
    if (!resolved || resolved.role !== "dono") {
      return json({ ok: false, reason: "session_expired" }, 401);
    }
    licenseId = resolved.licenseId;
  } else {
    const auth = await authorizeShopDevice(body);
    if (!auth.ok) return auth.response;
    licenseId = auth.licenseId;
  }
  await revokeAllSessions(licenseId);
  await audit(req, "sessions_revoked", licenseId, "", "painel");
  return json({ ok: true });
}

function invalidCredentials(): Response {
  // Mesma resposta para email inexistente e senha errada.
  return json(
    {
      ok: false,
      reason: "invalid_credentials",
      message: "Email ou senha não conferem. Confira e tente de novo — ou entre com a chave de licença.",
    },
    401,
  );
}

async function handleLoginEmail(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || email.length > 254 || !password || password.length > PANEL_PASSWORD_MAX) {
    await dummyPasswordVerify(password);
    return invalidCredentials();
  }
  const ip = clientIp(req);
  const emailHash = await sha256Hex(`email:${email}`);
  const [byEmailIp, byIp] = await Promise.all([
    rateCheck(`email:${emailHash}:${ip}`, 10),
    rateCheck(`ip:${ip}`, LOGIN_LIMIT_IP),
  ]);
  if (!byEmailIp || !byIp) {
    await audit(req, "login_rate_limited", null, email, "email");
    return json(
      {
        ok: false,
        reason: "rate_limited",
        message: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
      },
      429,
    );
  }
  const accounts = isValidEmail(email) ? await getAccountsByEmail(email) : [];
  const matches: OwnerAccount[] = [];
  for (const account of accounts) {
    if (await verifyPanelPassword(password, account.password_hash)) {
      matches.push(account);
    }
  }
  if (accounts.length === 0) await dummyPasswordVerify(password);
  if (matches.length === 0) {
    await audit(req, "login_fail", null, email, "email");
    return invalidCredentials();
  }
  if (matches.length > 1) {
    // Mesmo email+senha em mais de uma loja: não adivinhamos qual é.
    await audit(req, "login_ambiguous", null, email, "email");
    return json(
      {
        ok: false,
        reason: "multiple_shops",
        message:
          "Esse email e senha servem para mais de uma loja. Entre com a chave de licença da loja que você quer ver, ou use uma senha diferente em cada loja.",
      },
      409,
    );
  }
  const account = matches[0];
  const licenseId = account.license_id.toLowerCase();
  if (!account.active || account.role !== "dono") {
    await audit(req, "login_fail", licenseId, email, "email");
    return invalidCredentials();
  }
  if (String(account.plan || "").toLowerCase().includes("essencial")) {
    return json(
      {
        ok: false,
        reason: "plan_essencial",
        message: "O painel do administrador faz parte do plano Completo (R$ 79,90/mês).",
      },
      403,
    );
  }
  const licenseStatus = await panelLicenseStatus(licenseId);
  if (licenseStatus === "revoked") {
    await audit(req, "login_fail", licenseId, email, "email");
    return json(
      {
        ok: false,
        reason: "license_inactive",
        message: "A licença desta loja está inativa ou vencida. Renove para voltar ao painel.",
      },
      403,
    );
  }
  if (licenseStatus === "unknown") {
    return json({ ok: false, reason: "server_error" }, 502);
  }
  const shopName = await shopNameFor(licenseId);
  if (!shopName) {
    return json(
      {
        ok: false,
        reason: "not_synced",
        message:
          "Sua loja ainda não sincronizou com o painel. Abra o Assistec System atualizado no computador da loja, com internet, e tente entrar de novo.",
      },
      403,
    );
  }
  const { session, expiresAt } = await createPanelSession(req, licenseId, "dono", "email");
  await audit(req, "login_ok", licenseId, email, "email");
  return json({ ok: true, session, expiresAt, shopName, role: "dono" });
}

// Recuperação pela chave de ativação, direto no painel: define email/senha
// novos. Quem tem a chave já entra no painel, então isto não amplia poder;
// o rate limit é o mesmo do login por chave.
async function handleResetWithKey(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (typeof body.licenseKey !== "string" || body.licenseKey.length > 4096) {
    return json({ ok: false, reason: "invalid_key" }, 401);
  }
  if (!isStrongPanelPassword(body.password)) {
    return json(
      {
        ok: false,
        reason: "weak_password",
        message: "Crie uma senha com pelo menos 10 caracteres, com letras e números.",
      },
      400,
    );
  }
  if (!(await loginRateAllowed(req, body.licenseKey))) {
    return json(
      {
        ok: false,
        reason: "rate_limited",
        message: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
      },
      429,
    );
  }
  const parsed = await parseAndVerifyKey(body.licenseKey);
  if (!parsed.ok) return json({ ok: false, reason: "invalid_key" }, 401);
  if (isEssencialPlan(parsed.payload)) {
    return json({ ok: false, reason: "plan_essencial" }, 403);
  }
  const validated = await panelValidateLicense(body.licenseKey);
  if (!validated.ok) {
    const status = validated.reason === "invalid_key" ? 401 : 403;
    return json({ ok: false, reason: validated.reason }, status);
  }
  if (validated.licenseId !== (parsed.payload.id as string).toLowerCase()) {
    return json({ ok: false, reason: "not_found" }, 403);
  }
  const existing = await getAccountByLicense(validated.licenseId);
  const email = normalizeEmail(body.email) || (existing ? existing.email : "");
  if (!isValidEmail(email)) {
    return json(
      {
        ok: false,
        reason: "invalid_email",
        message: "Informe o email do dono para criar o acesso do painel.",
      },
      400,
    );
  }
  await upsertAccount(
    validated.licenseId,
    email,
    await hashPanelPassword(body.password),
    String(parsed.payload.p || "completo"),
  );
  await revokeAllSessions(validated.licenseId);
  await audit(req, "password_reset_key", validated.licenseId, email, "chave");
  return json({ ok: true, email });
}

async function handleLogout(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  // Sempre ok: sair não revela se a sessão existia.
  try {
    const resolved = await resolveSession(body.session);
    if (resolved?.sessionId) {
      await restFetch(`owner_sessions?id=eq.${resolved.sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ revoked_at: new Date().toISOString() }),
      });
      await audit(req, "logout", resolved.licenseId, "", resolved.loginMethod);
    }
  } catch (err) {
    console.error("owner logout failed", err);
  }
  return json({ ok: true });
}


async function handleSync(req: Request, body: Record<string, unknown>): Promise<Response> {
  // Sync vem do programa da loja: teto por IP antes da autenticação.
  if (!(await rateAllowed(await ipRateKey("owner_sync", req), 1200, 3600))) {
    return rateLimited();
  }
  const deviceHash = typeof body.deviceHash === "string"
    ? body.deviceHash.toLowerCase()
    : "";
  if (!DEVICE_HASH_RE.test(deviceHash)) {
    return json({ ok: false, reason: "invalid_device" }, 400);
  }
  if (typeof body.licenseKey !== "string" || body.licenseKey.length > 4096) {
    return json({ ok: false, reason: "invalid_key" }, 400);
  }
  const parsed = await parseAndVerifyKey(body.licenseKey);
  if (!parsed.ok) {
    return json({ ok: false, reason: "invalid_key" }, 401);
  }
  const active = await confirmLicenseActive(body.licenseKey, deviceHash);
  if (!active.ok) {
    return json({ ok: false, reason: active.reason }, 403);
  }
  // Painel do administrador é recurso do plano Completo.
  if (isEssencialPlan(parsed.payload)) {
    return json({ ok: false, reason: "plan_essencial" }, 403);
  }
  // Loja sincroniza a cada 2 min (30/h) + debounce em mudança de OS:
  // 300/h por loja é folga grande sem deixar abuso passar.
  const syncLicenseId = (parsed.payload.id as string).toLowerCase();
  if (!(await rateAllowed(`owner_sync:license:${syncLicenseId}`, 300, 3600))) {
    return rateLimited();
  }
  const snapshot = sanitizeSnapshot(body.snapshot);
  if (!snapshot) {
    return json({ ok: false, reason: "invalid_snapshot" }, 400);
  }
  const licenseId = (parsed.payload.id as string).toLowerCase();
  const res = await restFetch("owner_shops?on_conflict=license_id", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      license_id: licenseId,
      shop_name: snapshot.shop.name,
      shop_phone: snapshot.shop.phone,
      snapshot,
      synced_at: snapshot.syncedAt,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`owner sync failed ${res.status}`);
  return json({ ok: true });
}

async function handleLogin(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (typeof body.licenseKey !== "string" || body.licenseKey.length > 4096) {
    return json({ ok: false, reason: "invalid_key" }, 401);
  }
  if (!(await loginRateAllowed(req, body.licenseKey))) {
    return json(
      {
        ok: false,
        reason: "rate_limited",
        message: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
      },
      429,
    );
  }
  const parsed = await parseAndVerifyKey(body.licenseKey);
  if (!parsed.ok) {
    return json({ ok: false, reason: "invalid_key" }, 401);
  }
  if (isEssencialPlan(parsed.payload)) {
    return json(
      {
        ok: false,
        reason: "plan_essencial",
        message:
          "O painel do administrador faz parte do plano Completo (R$ 79,90/mês).",
      },
      403,
    );
  }
  const validated = await panelValidateLicense(body.licenseKey);
  if (!validated.ok) {
    const status = validated.reason === "invalid_key" ? 401 : 403;
    return json({ ok: false, reason: validated.reason }, status);
  }
  // O id assinado na chave tem que ser o mesmo do registro no servidor.
  if (validated.licenseId !== (parsed.payload.id as string).toLowerCase()) {
    return json({ ok: false, reason: "not_found" }, 403);
  }
  const res = await restFetch(
    `owner_shops?license_id=eq.${validated.licenseId}&select=shop_name&limit=1`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner login lookup failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) {
    return json(
      {
        ok: false,
        reason: "not_synced",
        message:
          "Sua loja ainda não sincronizou com o painel. Abra o Assistec System atualizado no computador da loja, com internet, e tente entrar de novo.",
      },
      403,
    );
  }
  const { session, expiresAt } = await createPanelSession(
    req,
    validated.licenseId,
    "dono",
    "chave",
  );
  await audit(req, "login_ok", validated.licenseId, "", "chave");
  return json({
    ok: true,
    session,
    expiresAt,
    shopName: cleanText(rows[0].shop_name, 120) || "Minha oficina",
    role: "dono",
  });
}

async function handleDashboard(body: Record<string, unknown>): Promise<Response> {
  const resolved = await resolveSession(body.session);
  if (!resolved) {
    return json({ ok: false, reason: "session_expired" }, 401);
  }
  const licenseId = resolved.licenseId;
  // Página atualiza a cada 1 min por aparelho: 600/h por loja.
  if (!(await rateAllowed(`owner_dashboard:license:${licenseId}`, 600, 3600))) {
    return rateLimited();
  }
  // Licença revogada/vencida derruba a sessão na hora (a página limpa a
  // sessão e volta para o login ao receber 401 session_expired).
  const licenseStatus = await panelLicenseStatus(licenseId);
  if (licenseStatus === "revoked") {
    return json({ ok: false, reason: "session_expired" }, 401);
  }
  if (licenseStatus === "unknown") {
    return json({ ok: false, reason: "server_error" }, 502);
  }
  const res = await restFetch(
    `owner_shops?license_id=eq.${licenseId}&select=shop_name,shop_phone,snapshot,synced_at&limit=1`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner dashboard failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) {
    return json(
      {
        ok: false,
        reason: "not_synced",
        message:
          "Sua loja ainda não sincronizou com o painel. Abra o Assistec System atualizado no computador da loja, com internet, e tente entrar de novo.",
      },
      403,
    );
  }
  // Re-sanitiza na saída também: mesmo que algo estranho tenha sido
  // gravado, o painel só recebe os campos do contrato.
  const snapshot: Snapshot = sanitizeSnapshot(rows[0].snapshot);
  if (!snapshot) {
    return json({ ok: false, reason: "not_synced" }, 403);
  }
  return json({
    ok: true,
    shop: {
      name: cleanText(rows[0].shop_name, 120) || snapshot.shop.name,
      phone: cleanPhone(rows[0].shop_phone) || snapshot.shop.phone,
    },
    syncedAt: cleanIsoDate(rows[0].synced_at) || snapshot.syncedAt,
    orders: snapshot.orders,
    cash: snapshot.cash,
    stock: snapshot.stock,
    reports: snapshot.reports,
    role: resolved.role,
    loginMethod: resolved.loginMethod,
  });
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return json({ ok: true });
  if (req.method !== "POST") return json({ ok: false, reason: "method_not_allowed" }, 405);

  // Fail-closed: se a publishable sumir do ambiente, recusa em vez de
  // liberar a função para qualquer chamador. O programa trata 5xx como
  // "não deu para conferir agora" e usa a folga offline, sem travar a loja.
  const expectedKey = expectedPublishableKey();
  if (!expectedKey) {
    return json({ ok: false, reason: "server_misconfigured" }, 503);
  }
  if (!timingSafeEqual(req.headers.get("apikey") || "", expectedKey)) {
    return json({ ok: false, reason: "invalid_client" }, 401);
  }

  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    return json({ ok: false, reason: "payload_too_large" }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ ok: false, reason: "invalid_json" }, 400);
  }

  try {
    if (body.action === "sync") return await handleSync(req, body);
    if (body.action === "login") return await handleLogin(req, body);
    if (body.action === "login_email") return await handleLoginEmail(req, body);
    if (body.action === "account_register") return await handleAccountRegister(req, body);
    if (body.action === "account_status") return await handleAccountStatus(req, body);
    if (body.action === "account_reset_with_key") return await handleResetWithKey(req, body);
    if (body.action === "account_revoke_sessions") return await handleRevokeSessions(req, body);
    if (body.action === "logout") return await handleLogout(req, body);
    if (body.action === "dashboard") return await handleDashboard(body);
    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("owner-panel function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
