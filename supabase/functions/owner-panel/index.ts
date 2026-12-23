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
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ORDERS = 500;
const MAX_STOCK_ITEMS = 1000;
const MAX_RECENT = 50;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;
// Login: no máximo 20 tentativas por chave+IP e 60 por IP a cada 15 min.
const LOGIN_LIMIT_KEY_IP = 20;
const LOGIN_LIMIT_IP = 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;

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

// ---- Sessão curta assinada (HMAC) -------------------------------------------
// A chave do HMAC deriva da chave secret do servidor (que só existe nos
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

async function issueSession(
  licenseId: string,
): Promise<{ session: string; expiresAt: string }> {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ lid: licenseId, exp })),
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      await sessionKey(),
      new TextEncoder().encode(payload),
    ),
  );
  return {
    session: `${payload}.${base64UrlEncode(signature)}`,
    expiresAt: new Date(exp).toISOString(),
  };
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
    syncedAt: cleanIsoDate(s.syncedAt) || new Date().toISOString(),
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

// ---- Ações --------------------------------------------------------------------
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
  const { session, expiresAt } = await issueSession(validated.licenseId);
  return json({
    ok: true,
    session,
    expiresAt,
    shopName: cleanText(rows[0].shop_name, 120) || "Minha oficina",
  });
}

async function handleDashboard(body: Record<string, unknown>): Promise<Response> {
  const licenseId = await verifySession(body.session);
  if (!licenseId) {
    return json({ ok: false, reason: "session_expired" }, 401);
  }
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
    if (body.action === "dashboard") return await handleDashboard(body);
    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("owner-panel function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
