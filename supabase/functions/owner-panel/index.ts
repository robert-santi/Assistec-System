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
//     que a loja já tenha sincronizado alguma vez. Devolve sessão opaca
//     longa e revogável (ver abaixo); a chave crua nunca é guardada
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
// Sessões são opacas (só o hash do token fica no banco) e revogáveis,
// com validade deslizante de 30 dias: cada uso renova o prazo (no máximo
// 1 renovação por dia), então o app abre já logado e só pede login de
// novo após 30 dias sem uso, logout ou revogação (troca de senha,
// funcionário desativado, licença revogada). Senha/chave nunca são
// guardadas no aparelho — só o token. Sessões HMAC antigas valem até
// expirar (compat); sessões de 4h já emitidas ganham o prazo novo no
// primeiro uso depois desta publicação, sem novo login.
// Papel nesta fase: só "dono" (coluna pronta para funcionário liberado
// pelo dono numa fase seguinte). Login/acesso geram trilha de auditoria
// (owner_audit_log, sem email cru nem segredo).
//
// Fases B+C+D do App Assistec System (31/12/2026) — fila de comandos,
// venda pelo celular, funcionários com permissões e push:
// - { action: "command_create", session, command: { clientId, type,
//     payload, baseUpdatedAt? } } — dono pode tudo; funcionário só o
//     que a permissão dele libera. Tipos (canônicos da página):
//     create_customer, create_order, update_order_status,
//     add_order_note, create_sale (Fase C: venda aplicada
//     pelo PC no caixa aberto, com baixa de estoque). Idempotente por
//     (license_id, client_id): reenvio devolve o comando existente.
// - { action: "command_list", session } — últimos 50 da loja, para o
//     app mostrar "aguardando o PC da loja" / aplicado / recusado.
// - { action: "command_pull", licenseKey, deviceHash } — o PC puxa os
//     pendentes (mais antigos primeiro, teto 50).
// - { action: "command_ack", licenseKey, deviceHash, results:
//     [{ id, status: "applied"|"rejected", reason?, result? }] } — o PC
//     confirma o que aplicou/recusou; só mexe em pendente da própria
//     licença. O PC é a fonte da verdade: comando nunca altera dado
//     direto na nuvem, e conflito (ex.: OS já mudou no PC) volta como
//     recusa com motivo, nunca sobrescreve em silêncio.
// - account_register (pelo app da loja, ADMIN local) aceita role
//   "funcionario" + permissions {os, clientes, estoque, vendas,
//   financeiro}: conta própria do app, sem subir senha/hash local.
//   login_email aceita funcionário ativo; dashboard dele vem filtrado
//   no servidor (sem financeiro, sem caixa/relatório de dinheiro).
// - { action: "push_config" | "push_subscribe" | "push_unsubscribe",
//     session, ... } — inscrição Web Push do aparelho. O envio (comando
//     aplicado/recusado no ack, OS pronta no sync) usa VAPID dos
//     secrets da função (VAPID_PUBLIC_KEY/PRIVATE_KEY/SUBJECT); sem
//     eles, nada é enviado e o app segue normal. A chave privada nunca
//     vai para o repo nem para a página.
// Payload de comando é whitelist estrita por tipo: senha do aparelho,
// foto, CPF/documento, IMEI/série e custo nunca entram — campo fora da
// whitelist é descartado antes de gravar (migration
// 20261231-assistec-nuvem-app-fila.sql, tabela owner_commands).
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
// Validade deslizante: 30 dias sem uso. Renova quando faltam menos de
// 29 dias (ou seja, no máximo ~1x por dia por sessão ativa).
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_WHEN_REMAINING_MS = 29 * 24 * 60 * 60 * 1000;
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

// Nomes canônicos são os da página do app; os aliases antigos são
// aceitos na entrada e normalizados antes de gravar.
const COMMAND_TYPES = new Set([
  "create_customer",
  "create_order",
  "update_order_status",
  "add_order_note",
  "create_sale",
]);
const COMMAND_ALIASES: Record<string, string> = {
  create_work_order: "create_order",
  set_os_status: "update_order_status",
  add_os_note: "add_order_note",
};
function normalizeCommandType(type: string): string {
  return COMMAND_ALIASES[type] || type;
}
// Formas que o PDV aceita numa venda (mesmas de validateSalePayments
// no programa): venda pelo celular não inventa forma nova.
const SALE_PAYMENT_METHODS = new Set(["DINHEIRO", "PIX", "CREDITO", "DEBITO"]);
const MAX_SALE_ITEMS = 50;
const MAX_SALE_PAYMENTS = 6;

// Permissões do funcionário no app (Fase D). Dono tem todas, sempre.
const PERMISSION_KEYS = ["os", "clientes", "estoque", "vendas", "financeiro"] as const;
type Permissions = Record<(typeof PERMISSION_KEYS)[number], boolean>;
const ALL_PERMISSIONS: Permissions = {
  os: true,
  clientes: true,
  estoque: true,
  vendas: true,
  financeiro: true,
};
const NO_PERMISSIONS: Permissions = {
  os: false,
  clientes: false,
  estoque: false,
  vendas: false,
  financeiro: false,
};

function sanitizePermissions(raw: unknown): Permissions {
  const r = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const out = { ...NO_PERMISSIONS };
  for (const key of PERMISSION_KEYS) out[key] = r[key] === true;
  return out;
}

// Qual permissão cada comando exige do funcionário (dono ignora).
const COMMAND_PERMISSION: Record<string, (typeof PERMISSION_KEYS)[number]> = {
  create_customer: "clientes",
  create_order: "os",
  update_order_status: "os",
  add_order_note: "os",
  create_sale: "vendas",
};

// A página lê finance/reports/values; o servidor guarda
// os/clientes/estoque/vendas/financeiro. Devolve os dois vocabulários.
function permissionsForPage(permissions: Permissions): Record<string, boolean> {
  return {
    ...permissions,
    finance: permissions.financeiro,
    reports: permissions.financeiro,
    values: permissions.financeiro,
  };
}
const COMMAND_CLIENT_ID_RE = /^[A-Za-z0-9._:-]{8,80}$/;
const MAX_COMMANDS = 50;

const DEVICE_TYPES = new Set([
  "CELULAR",
  "TABLET",
  "NOTEBOOK",
  "DESKTOP",
  "ALL_IN_ONE",
  "CONSOLE",
  "SMARTWATCH",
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
  permissions?: unknown;
  updated_at: string;
};

const ACCOUNT_SELECT =
  "license_id,email,password_hash,role,active,plan,permissions,updated_at";

// Fase D: a loja tem dono + funcionários (uma linha por email). A conta
// do dono é a de role 'dono'; funcionário nunca vira dono por aqui.
async function getAccountsByLicense(licenseId: string): Promise<OwnerAccount[]> {
  const res = await restFetch(
    `owner_accounts?license_id=eq.${licenseId}&select=${ACCOUNT_SELECT}&limit=50`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner account lookup failed ${res.status}`);
  const rows = await res.json() as OwnerAccount[];
  return Array.isArray(rows) ? rows : [];
}

async function getOwnerAccount(licenseId: string): Promise<OwnerAccount | null> {
  const accounts = await getAccountsByLicense(licenseId);
  return accounts.find((a) => a.role === "dono") || null;
}

async function getAccountByLicenseEmail(
  licenseId: string,
  email: string,
): Promise<OwnerAccount | null> {
  const res = await restFetch(
    `owner_accounts?license_id=eq.${licenseId}&email=eq.${
      encodeURIComponent(email)
    }&select=${ACCOUNT_SELECT}&limit=1`,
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
  role: string = "dono",
  permissions: Permissions = ALL_PERMISSIONS,
): Promise<void> {
  const res = await restFetch("owner_accounts?on_conflict=license_id,email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      license_id: licenseId,
      email,
      password_hash: passwordHash,
      role,
      active: true,
      plan,
      permissions: role === "dono" ? ALL_PERMISSIONS : permissions,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`owner account save failed ${res.status}`);
}

async function deleteAccount(licenseId: string, email: string): Promise<void> {
  const res = await restFetch(
    `owner_accounts?license_id=eq.${licenseId}&email=eq.${encodeURIComponent(email)}`,
    { method: "DELETE", headers: { Prefer: "return=minimal" } },
  );
  if (!res.ok) throw new Error(`owner account delete failed ${res.status}`);
}

// Sessão opaca: o navegador guarda o token; o banco guarda só o hash.
// Revogar = marcar revoked_at (logout, troca de senha, botão no app).
async function createPanelSession(
  req: Request,
  licenseId: string,
  role: string,
  loginMethod: string,
  accountEmail: string = "",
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
      account_email: accountEmail || null,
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
  // Email da conta do app ("" = login por chave/HMAC antigo = dono).
  email: string;
  permissions: Permissions;
  loginMethod: string;
  sessionId: string | null; // null = sessão HMAC antiga (sem revogação)
  // Validade (já renovada) da sessão opaca; null na HMAC antiga. O
  // dashboard devolve como sessionExpiresAt pra página atualizar o
  // prazo guardado no aparelho.
  expiresAt: string | null;
};

// Renovação deslizante, best-effort: se o PATCH falhar, a sessão segue
// válida até o prazo antigo e a próxima chamada tenta de novo — nunca
// derruba uma requisição válida por causa da renovação.
async function maybeRenewSession(
  sessionId: string,
  currentExpMs: number,
): Promise<string> {
  const now = Date.now();
  if (currentExpMs - now >= SESSION_RENEW_WHEN_REMAINING_MS) {
    return new Date(currentExpMs).toISOString();
  }
  const renewed = new Date(now + SESSION_TTL_MS).toISOString();
  try {
    const res = await restFetch(
      `owner_sessions?id=eq.${sessionId}&revoked_at=is.null`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ expires_at: renewed }),
      },
    );
    if (!res.ok) return new Date(currentExpMs).toISOString();
  } catch {
    return new Date(currentExpMs).toISOString();
  }
  return renewed;
}

async function resolveSession(session: unknown): Promise<ResolvedSession | null> {
  if (typeof session === "string" && session.startsWith("ps1.")) {
    if (session.length > 128) return null;
    const tokenHash = await sha256Hex(session);
    const res = await restFetch(
      `owner_sessions?token_hash=eq.${tokenHash}&select=id,license_id,role,account_email,login_method,expires_at,revoked_at&limit=1`,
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
    const licenseId = String(row.license_id).toLowerCase();
    const email = typeof row.account_email === "string"
      ? row.account_email.toLowerCase()
      : "";
    // Papel e permissões frescos da conta: funcionário desativado ou
    // com permissão retirada perde o acesso na hora, sem esperar a
    // sessão vencer. Sessão sem email é login por chave = dono.
    if (email) {
      const account = await getAccountByLicenseEmail(licenseId, email);
      if (!account || !account.active) return null;
      const sessionId = typeof row.id === "string" ? row.id : null;
      return {
        licenseId,
        role: account.role,
        email,
        permissions: account.role === "dono"
          ? ALL_PERMISSIONS
          : sanitizePermissions(account.permissions),
        loginMethod: typeof row.login_method === "string" ? row.login_method : "email",
        sessionId,
        expiresAt: sessionId ? await maybeRenewSession(sessionId, exp) : null,
      };
    }
    const sessionId = typeof row.id === "string" ? row.id : null;
    return {
      licenseId,
      role: "dono",
      email: "",
      permissions: ALL_PERMISSIONS,
      loginMethod: typeof row.login_method === "string" ? row.login_method : "chave",
      sessionId,
      expiresAt: sessionId ? await maybeRenewSession(sessionId, exp) : null,
    };
  }
  // Compatibilidade: sessão HMAC emitida antes da Fase 1 vale até expirar;
  // o próximo login já nasce opaco, revogável e renovável.
  const licenseId = await verifySession(session);
  if (!licenseId) return null;
  return {
    licenseId,
    role: "dono",
    email: "",
    permissions: permissionsForPage(ALL_PERMISSIONS),
    loginMethod: "chave",
    sessionId: null,
    expiresAt: null,
  };
}

// Derruba só as sessões de uma conta (troca de senha do funcionário
// não expulsa o dono, e vice-versa o dono derruba tudo no cadastro dele).
async function revokeSessionsFor(licenseId: string, email: string): Promise<void> {
  const res = await restFetch(
    `owner_sessions?license_id=eq.${licenseId}&account_email=eq.${
      encodeURIComponent(email)
    }&revoked_at=is.null`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ revoked_at: new Date().toISOString() }),
    },
  );
  if (!res.ok) throw new Error(`owner session revoke failed ${res.status}`);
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
// Conta do dono OU de funcionário criada/atualizada a partir do app da
// loja (ADMIN local; a prova é licença+aparelho). Funcionário ganha
// email/senha PRÓPRIOS do app e permissões — a senha/hash local dele
// nunca sobe. Só existe UM dono por loja: cadastrar dono com email novo
// substitui o dono anterior.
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
  const role = body.role === "funcionario" ? "funcionario" : "dono";
  const permissions = role === "dono"
    ? ALL_PERMISSIONS
    : sanitizePermissions(body.permissions);
  const accounts = await getAccountsByLicense(auth.licenseId);
  const existing = accounts.find((a) => a.email === email) || null;
  // Um email, um papel: funcionário não usa o email do dono (e o dono
  // não "rebaixa" funcionário pelo mesmo email sem trocar o email).
  if (existing && existing.role !== role) {
    return json(
      {
        ok: false,
        reason: "email_in_use",
        message: existing.role === "dono"
          ? "Esse email já é o acesso do dono. Use outro email para o funcionário."
          : "Esse email já é de um funcionário. Use outro email para o dono.",
      },
      409,
    );
  }
  if (role === "dono") {
    const previousOwner = accounts.find((a) => a.role === "dono" && a.email !== email);
    if (previousOwner) await deleteAccount(auth.licenseId, previousOwner.email);
  }
  await upsertAccount(
    auth.licenseId,
    email,
    await hashPanelPassword(body.password),
    String(auth.payload.p || "completo"),
    role,
    permissions,
  );
  // Trocar a senha derruba as sessões daquela conta; trocar a do dono
  // derruba todas (comportamento da Fase 1: vazou, expulsa todo mundo).
  if (role === "dono") await revokeAllSessions(auth.licenseId);
  else await revokeSessionsFor(auth.licenseId, email);
  await audit(
    req,
    existing ? "account_updated" : "account_created",
    auth.licenseId,
    email,
    "app",
  );
  return json({ ok: true, email, role, permissions: permissionsForPage(permissions) });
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
  const accounts = await getAccountsByLicense(auth.licenseId);
  const owner = accounts.find((a) => a.role === "dono") || null;
  return json({
    ok: true,
    registered: Boolean(owner),
    email: owner ? owner.email : "",
    role: "dono",
    // Lista para a tela do PC mostrar quem tem acesso ao app (sem hash).
    accounts: accounts.map((a) => ({
      email: a.email,
      role: a.role,
      active: a.active,
      permissions: permissionsForPage(
        a.role === "dono" ? ALL_PERMISSIONS : sanitizePermissions(a.permissions),
      ),
    })),
  });
}

// Desativa um funcionário: não entra mais e as sessões dele caem. O
// dono não é desativado por aqui (troca-se email/senha no cadastro).
async function handleAccountDeactivate(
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
  const auth = await authorizeShopDevice(body);
  if (!auth.ok) return auth.response;
  const account = await getAccountByLicenseEmail(auth.licenseId, email);
  if (!account || account.role !== "funcionario") {
    return json(
      {
        ok: false,
        reason: "not_found",
        message: "Funcionário não encontrado com esse email no app.",
      },
      404,
    );
  }
  const res = await restFetch(
    `owner_accounts?license_id=eq.${auth.licenseId}&email=eq.${
      encodeURIComponent(email)
    }`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ active: false, updated_at: new Date().toISOString() }),
    },
  );
  if (!res.ok) throw new Error(`owner account deactivate failed ${res.status}`);
  await revokeSessionsFor(auth.licenseId, email);
  await audit(req, "account_deactivated", auth.licenseId, email, "app");
  return json({ ok: true, email });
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
  if (!account.active) {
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
  const permissions = account.role === "dono"
    ? ALL_PERMISSIONS
    : sanitizePermissions(account.permissions);
  const { session, expiresAt } = await createPanelSession(
    req,
    licenseId,
    account.role,
    "email",
    email,
  );
  await audit(req, "login_ok", licenseId, email, "email");
  return json({
    ok: true,
    session,
    expiresAt,
    shopName,
    role: account.role,
    email,
    permissions: permissionsForPage(permissions),
  });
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
  const existing = await getOwnerAccount(validated.licenseId);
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
  // Um dono só: dono anterior com outro email sai (quem tem a chave
  // manda); funcionário com o mesmo email vira o dono novo.
  const accounts = await getAccountsByLicense(validated.licenseId);
  for (const account of accounts) {
    if (account.role === "dono" && account.email !== email) {
      await deleteAccount(validated.licenseId, account.email);
    }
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



// ---- Fila de comandos do app (Fases B+C) ------------------------------------
// O celular pede, o PC aplica. Payload whitelist estrita por tipo:
// senha do aparelho, foto, CPF/documento, IMEI/série e custo nunca
// entram — campo fora da whitelist é descartado, não gravado.
type CommandPayloadResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; message: string };

function invalidCommand(message: string): CommandPayloadResult {
  return { ok: false, message };
}

function sanitizeCommandPayload(
  type: string,
  raw: unknown,
  baseUpdatedAt?: unknown,
): CommandPayloadResult {
  const p = asRecord(raw);
  if (type === "create_customer") {
    const name = cleanText(p.name, 120);
    const phone = cleanPhone(p.phone);
    if (name.length < 2) return invalidCommand("Informe o nome do cliente.");
    if (phone.replace(/\D/g, "").length < 8) {
      return invalidCommand("Informe o telefone do cliente com DDD.");
    }
    return { ok: true, payload: { name, phone } };
  }
  if (type === "create_order") {
    const customerName = cleanText(p.customerName, 120);
    const customerPhone = cleanPhone(p.customerPhone);
    // Página manda deviceBrand/deviceModel (marca e/ou modelo).
    const brand = cleanText(p.deviceBrand ?? p.brand, 60);
    const model = cleanText(p.deviceModel ?? p.model, 80);
    const deviceTypeRaw = typeof p.deviceType === "string"
      ? p.deviceType.trim().toUpperCase()
      : "";
    const reportedIssue = cleanText(p.reportedIssue, 1000);
    if (customerName.length < 2) return invalidCommand("Informe o nome do cliente.");
    if (!brand && !model) {
      return invalidCommand("Informe marca e/ou modelo do aparelho.");
    }
    if (!reportedIssue) return invalidCommand("Informe o defeito relatado pelo cliente.");
    let total = 0;
    if (p.total !== undefined && p.total !== null && p.total !== "") {
      const n = typeof p.total === "number" ? p.total : Number(p.total);
      if (!Number.isFinite(n) || n < 0) {
        return invalidCommand("O valor da OS não pode ser negativo.");
      }
      total = cleanMoney(n);
    }
    return {
      ok: true,
      payload: {
        customerName,
        ...(customerPhone ? { customerPhone } : {}),
        deviceBrand: brand,
        deviceModel: model,
        deviceType: DEVICE_TYPES.has(deviceTypeRaw) ? deviceTypeRaw : "CELULAR",
        reportedIssue,
        ...(total > 0 ? { total } : {}),
        ...(cleanIsoDate(p.forecastAt)
          ? { forecastAt: cleanIsoDate(p.forecastAt) }
          : {}),
      },
    };
  }
  if (type === "update_order_status") {
    // Página: { orderId, orderCode, status } + baseUpdatedAt no nível
    // do command (quando o celular viu a OS). baseStatus é opcional
    // (contrato antigo); o PC usa o que vier para detectar conflito.
    const orderId = cleanText(p.orderId ?? p.osId, 64);
    const orderCode = cleanText(p.orderCode ?? p.osCode, 32);
    const status = typeof p.status === "string" ? p.status.trim().toUpperCase() : "";
    const baseStatus = typeof p.baseStatus === "string"
      ? p.baseStatus.trim().toUpperCase()
      : "";
    if (!orderId && !orderCode) return invalidCommand("Informe qual OS mudar.");
    if (!OS_STATUSES.has(status)) return invalidCommand("Status da OS inválido.");
    if (baseStatus && !OS_STATUSES.has(baseStatus)) {
      return invalidCommand("Atualize a lista de OS no app e tente de novo.");
    }
    return {
      ok: true,
      payload: {
        orderId,
        orderCode,
        status,
        ...(baseStatus ? { baseStatus } : {}),
        baseUpdatedAt: cleanIsoDate(baseUpdatedAt ?? p.baseUpdatedAt),
      },
    };
  }
  if (type === "add_order_note") {
    const orderId = cleanText(p.orderId ?? p.osId, 64);
    const orderCode = cleanText(p.orderCode ?? p.osCode, 32);
    const note = cleanText(p.note, 1000);
    if (!orderId && !orderCode) return invalidCommand("Informe qual OS anotar.");
    if (!note) return invalidCommand("Escreva a anotação.");
    return { ok: true, payload: { orderId, orderCode, note } };
  }
  if (type === "create_sale") {
    const rawItems = Array.isArray(p.items) ? p.items : [];
    if (!rawItems.length || rawItems.length > MAX_SALE_ITEMS) {
      return invalidCommand("A venda precisa de pelo menos um item.");
    }
    const items: Array<Record<string, unknown>> = [];
    let subtotal = 0;
    for (const rawItem of rawItems) {
      const item = asRecord(rawItem);
      const productId = cleanText(item.productId, 64);
      const description = cleanText(item.description, 120);
      const qtyRaw = typeof item.qty === "number" ? item.qty : Number(item.qty);
      const priceRaw = typeof item.unitPrice === "number"
        ? item.unitPrice
        : Number(item.unitPrice);
      if (!description) return invalidCommand("Item da venda sem descrição.");
      if (!Number.isFinite(qtyRaw) || qtyRaw <= 0 || qtyRaw > 10_000) {
        return invalidCommand("Quantidade inválida num item da venda.");
      }
      if (!Number.isFinite(priceRaw) || priceRaw < 0) {
        return invalidCommand("Preço inválido num item da venda.");
      }
      const qty = Math.round(qtyRaw * 1000) / 1000;
      const unitPrice = cleanMoney(priceRaw);
      subtotal += qty * unitPrice;
      items.push({ productId, description, qty, unitPrice });
    }
    subtotal = Math.round(subtotal * 100) / 100;
    let discount = 0;
    if (p.discount !== undefined && p.discount !== null && p.discount !== "") {
      const n = typeof p.discount === "number" ? p.discount : Number(p.discount);
      if (!Number.isFinite(n) || n < 0) {
        return invalidCommand("O desconto não pode ser negativo.");
      }
      discount = cleanMoney(n);
    }
    if (discount > subtotal + 0.005) {
      return invalidCommand("O desconto é maior que o valor dos itens.");
    }
    discount = Math.min(discount, subtotal);
    const total = Math.round((subtotal - discount) * 100) / 100;
    const rawPayments = Array.isArray(p.payments) ? p.payments : [];
    if (rawPayments.length > MAX_SALE_PAYMENTS) {
      return invalidCommand("Formas de pagamento demais numa venda só.");
    }
    const payments: Array<Record<string, unknown>> = [];
    const seenMethods = new Set<string>();
    let paid = 0;
    for (const rawPayment of rawPayments) {
      const payment = asRecord(rawPayment);
      const method = typeof payment.method === "string"
        ? payment.method.trim().toUpperCase()
        : "";
      const amountRaw = typeof payment.amount === "number"
        ? payment.amount
        : Number(payment.amount);
      if (!SALE_PAYMENT_METHODS.has(method)) {
        return invalidCommand("Forma de pagamento inválida na venda.");
      }
      if (seenMethods.has(method)) {
        return invalidCommand("Junte os valores da mesma forma numa linha só.");
      }
      if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
        return invalidCommand("Valor de pagamento inválido na venda.");
      }
      seenMethods.add(method);
      const amount = cleanMoney(amountRaw);
      paid += amount;
      payments.push({ method, amount });
    }
    paid = Math.round(paid * 100) / 100;
    if (Math.abs(paid - total) > 0.01) {
      return invalidCommand(
        "Os pagamentos não somam o total da venda. Confira os valores.",
      );
    }
    return { ok: true, payload: { items, discount, payments } };
  }
  return invalidCommand("Tipo de comando inválido.");
}

// Resultado que o PC devolve no ack: só ids/código/números mínimos.
function sanitizeCommandResult(raw: unknown): Record<string, unknown> | null {
  const r = asRecord(raw);
  if (Object.keys(r).length === 0) return null;
  const out: Record<string, unknown> = {};
  for (const key of ["customerId", "osId", "osCode", "saleId", "saleCode", "status"]) {
    const value = cleanText(r[key], 64);
    if (value) out[key] = value;
  }
  if (typeof r.reused === "boolean") out.reused = r.reused;
  if (typeof r.total === "number" && Number.isFinite(r.total)) {
    out.total = cleanMoney(r.total);
  }
  return Object.keys(out).length ? out : null;
}

const COMMAND_SELECT =
  "id,license_id,client_id,type,payload,status,reason,result,created_by,created_at,applied_at";

function commandSummary(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id || ""),
    clientId: String(row.client_id || ""),
    type: String(row.type || ""),
    status: String(row.status || "pending"),
    createdAt: cleanIsoDate(row.created_at),
  };
}

async function findCommandByClientId(
  licenseId: string,
  clientId: string,
): Promise<Record<string, unknown> | null> {
  const res = await restFetch(
    `owner_commands?license_id=eq.${licenseId}&client_id=eq.${
      encodeURIComponent(clientId)
    }&select=${COMMAND_SELECT}&limit=1`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner command lookup failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function handleCommandCreate(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!(await rateAllowed(await ipRateKey("owner_command", req), 600, 3600))) {
    return rateLimited();
  }
  const resolved = await resolveSession(body.session);
  if (!resolved) return json({ ok: false, reason: "session_expired" }, 401);
  if (!(await rateAllowed(`owner_command:license:${resolved.licenseId}`, 300, 3600))) {
    return rateLimited();
  }
  const licenseStatus = await panelLicenseStatus(resolved.licenseId);
  if (licenseStatus === "revoked") {
    return json({ ok: false, reason: "session_expired" }, 401);
  }
  if (licenseStatus === "unknown") {
    return json({ ok: false, reason: "server_error" }, 502);
  }
  const command = asRecord(body.command);
  const clientId = typeof command.clientId === "string" ? command.clientId.trim() : "";
  const type = normalizeCommandType(
    typeof command.type === "string" ? command.type.trim() : "",
  );
  if (!COMMAND_CLIENT_ID_RE.test(clientId) || !COMMAND_TYPES.has(type)) {
    return json(
      {
        ok: false,
        reason: "invalid_command",
        message: "Pedido inválido. Atualize o app e tente de novo.",
      },
      400,
    );
  }
  // Funcionário só pede o que a permissão dele libera (dono pode tudo).
  if (resolved.role !== "dono" && !resolved.permissions[COMMAND_PERMISSION[type]]) {
    return json(
      {
        ok: false,
        reason: "forbidden",
        message: "Seu acesso no app não libera esta ação. Fale com o dono da loja.",
      },
      403,
    );
  }
  const sanitized = sanitizeCommandPayload(type, command.payload, command.baseUpdatedAt);
  if (!sanitized.ok) {
    return json(
      { ok: false, reason: "invalid_command", message: sanitized.message },
      400,
    );
  }
  // Idempotente: reenvio do mesmo clientId devolve o comando existente.
  const existing = await findCommandByClientId(resolved.licenseId, clientId);
  if (existing) {
    return json({ ok: true, command: { ...commandSummary(existing), payload: sanitized.payload } });
  }
  const res = await restFetch("owner_commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      license_id: resolved.licenseId,
      client_id: clientId,
      type,
      payload: sanitized.payload,
      status: "pending",
      created_by: resolved.email || "dono",
    }),
  });
  if (!res.ok) {
    // Corrida entre dois envios iguais: o unique barra o segundo e a
    // gente devolve o que já existe, em vez de erro para o app.
    const raced = await findCommandByClientId(resolved.licenseId, clientId)
      .catch(() => null);
    if (raced) {
      return json({ ok: true, command: { ...commandSummary(raced), payload: sanitized.payload } });
    }
    throw new Error(`owner command create failed ${res.status}`);
  }
  const rows = await res.json().catch(() => []) as Array<Record<string, unknown>>;
  const row = Array.isArray(rows) && rows.length
    ? rows[0]
    : await findCommandByClientId(resolved.licenseId, clientId);
  if (!row) throw new Error("owner command create returned no row");
  await audit(req, "command_created", resolved.licenseId, resolved.email, resolved.loginMethod);
  return json({
    ok: true,
    command: { ...commandSummary(row), payload: sanitized.payload },
  });
}

async function handleCommandList(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const resolved = await resolveSession(body.session);
  if (!resolved) return json({ ok: false, reason: "session_expired" }, 401);
  if (!(await rateAllowed(`owner_command_list:license:${resolved.licenseId}`, 600, 3600))) {
    return rateLimited();
  }
  // Dono vê a fila inteira; funcionário, só os pedidos dele.
  const mine = resolved.role !== "dono"
    ? `&created_by=eq.${encodeURIComponent(resolved.email)}`
    : "";
  const res = await restFetch(
    `owner_commands?license_id=eq.${resolved.licenseId}${mine}&select=${COMMAND_SELECT}&order=created_at.desc&limit=${MAX_COMMANDS}`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner command list failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  return json({
    ok: true,
    commands: (Array.isArray(rows) ? rows : []).map((row) => {
      const sanitized = sanitizeCommandPayload(
        normalizeCommandType(String(row.type || "")),
        row.payload,
      );
      return {
        ...commandSummary(row),
        payload: sanitized.ok ? sanitized.payload : {},
        reason: cleanText(row.reason, 300) || null,
        result: sanitizeCommandResult(row.result),
        appliedAt: cleanIsoDate(row.applied_at),
      };
    }),
  });
}

async function handleCommandPull(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!(await rateAllowed(await ipRateKey("owner_command_pull", req), 1200, 3600))) {
    return rateLimited();
  }
  const auth = await authorizeShopDevice(body);
  if (!auth.ok) return auth.response;
  if (!(await rateAllowed(`owner_command_pull:license:${auth.licenseId}`, 300, 3600))) {
    return rateLimited();
  }
  const res = await restFetch(
    `owner_commands?license_id=eq.${auth.licenseId}&status=eq.pending&select=${COMMAND_SELECT}&order=created_at.asc&limit=${MAX_COMMANDS}`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner command pull failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  const commands: Array<Record<string, unknown>> = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const type = normalizeCommandType(String(row.type || ""));
    // Re-sanitiza na saída: o PC só recebe campo da whitelist, mesmo
    // que algo estranho tenha sido gravado na tabela.
    const sanitized = sanitizeCommandPayload(type, row.payload);
    if (!sanitized.ok) continue;
    commands.push({
      id: String(row.id || ""),
      clientId: String(row.client_id || ""),
      type,
      payload: sanitized.payload,
      createdAt: cleanIsoDate(row.created_at),
    });
  }
  return json({ ok: true, commands });
}

const COMMAND_TYPE_LABEL: Record<string, string> = {
  create_customer: "Cliente cadastrado",
  create_order: "OS aberta",
  update_order_status: "Status da OS atualizado",
  add_order_note: "Anotação na OS",
  create_sale: "Venda registrada",
};

async function handleCommandAck(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  if (!(await rateAllowed(await ipRateKey("owner_command_ack", req), 1200, 3600))) {
    return rateLimited();
  }
  const auth = await authorizeShopDevice(body);
  if (!auth.ok) return auth.response;
  if (!(await rateAllowed(`owner_command_ack:license:${auth.licenseId}`, 300, 3600))) {
    return rateLimited();
  }
  const rawResults = Array.isArray(body.results)
    ? body.results.slice(0, MAX_COMMANDS)
    : [];
  let updated = 0;
  const done: Array<{ type: string; status: string; reason: string }> = [];
  for (const raw of rawResults) {
    const item = asRecord(raw);
    const id = typeof item.id === "string" ? item.id.toLowerCase() : "";
    const status = item.status === "applied" || item.status === "rejected"
      ? item.status
      : "";
    if (!UUID_RE.test(id) || !status) continue;
    const reason = status === "rejected"
      ? cleanText(item.reason, 300) || "O PC não conseguiu aplicar este pedido."
      : null;
    // Só pendente da PRÓPRIA licença: ack repetido ou de outra loja
    // simplesmente não atualiza nada.
    const res = await restFetch(
      `owner_commands?id=eq.${id}&license_id=eq.${auth.licenseId}&status=eq.pending&select=id,type`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          status,
          reason,
          result: sanitizeCommandResult(item.result),
          applied_at: new Date().toISOString(),
        }),
      },
    );
    if (!res.ok) throw new Error(`owner command ack failed ${res.status}`);
    const rows = await res.json().catch(() => []) as Array<Record<string, unknown>>;
    if (Array.isArray(rows) && rows.length) {
      updated += rows.length;
      done.push({ type: String(rows[0].type || ""), status, reason: reason || "" });
    }
  }
  if (updated > 0) {
    await audit(req, "command_ack", auth.licenseId, "", "app");
    // Push de confirmação (best-effort; sem VAPID configurado, pula).
    const applied = done.filter((d) => d.status === "applied");
    const rejected = done.filter((d) => d.status === "rejected");
    const parts: string[] = [];
    if (applied.length === 1) {
      parts.push(`${COMMAND_TYPE_LABEL[applied[0].type] || "Pedido aplicado"} no PC da loja.`);
    } else if (applied.length > 1) {
      parts.push(`${applied.length} pedidos aplicados no PC da loja.`);
    }
    if (rejected.length === 1) {
      parts.push(`Um pedido foi recusado: ${rejected[0].reason}`);
    } else if (rejected.length > 1) {
      parts.push(`${rejected.length} pedidos foram recusados no PC. Veja o motivo no app.`);
    }
    await sendPushToLicense(auth.licenseId, {
      title: "App Assistec System",
      body: parts.join(" "),
      url: "/",
    }).catch((err) => console.error("push command_ack failed", err));
  }
  return json({ ok: true, updated });
}

// Dashboard filtrado pelas permissões do funcionário (dono vê tudo).
// O corte é no servidor: o celular nem recebe o que não pode ver.
function applyPermissionsToSnapshot(
  snapshot: NonNullable<Snapshot>,
  permissions: Permissions,
): NonNullable<Snapshot> {
  if (PERMISSION_KEYS.every((k) => permissions[k])) return snapshot;
  const out = snapshot;
  if (!permissions.os) {
    out.orders = [];
    if (out.reports) {
      const os = asRecord(out.reports.os);
      out.reports.os = {
        byStatus: [],
        openCount: 0,
        readyCount: 0,
        lateCount: 0,
        openedInPeriod: 0,
        deliveredInPeriod: 0,
        avgRepairHours: null,
        avgRepairCount: 0,
        daily: [],
      };
      void os;
    }
  }
  if (!permissions.estoque) {
    out.stock = { totalProducts: 0, lowCount: 0, items: [] };
    if (out.reports) {
      out.reports.stock = {
        retailValue: 0,
        units: 0,
        totalProducts: 0,
        lowCount: 0,
        outCount: 0,
        soldQtyInPeriod: 0,
        topSold: [],
      };
    }
  }
  if (!permissions.financeiro) {
    // Caixa e relatório de dinheiro somem; valor da OS também.
    out.cash = {
      open: out.cash.open === true,
      openedAt: out.cash.openedAt ?? null,
      todaySales: 0,
      todayReceived: 0,
      todayByMethod: {},
      last7Sales: 0,
      last30Sales: 0,
      recentSales: [],
      recentMovements: [],
    };
    out.orders = out.orders.map((o) => ({ ...o, total: 0, balance: 0 }));
    if (out.reports) {
      out.reports.sales = [];
      out.reports.receipts = [];
      out.reports.finance = {
        receivableOrders: 0,
        receivableOpenSales: 0,
        receivableTotal: 0,
        payableOpen: 0,
        payableOverdue: 0,
        payableNext30: 0,
        upcomingPayables: [],
      };
      const os = asRecord(out.reports.os);
      if (Array.isArray(os.byStatus)) {
        os.byStatus = (os.byStatus as Array<Record<string, unknown>>).map((row) => ({
          ...row,
          total: 0,
          balance: 0,
        }));
      }
    }
  }
  if (!permissions.vendas && out.reports) {
    out.reports.sales = [];
  }
  return out;
}

// ---- Push (Web Push com VAPID, sem dependência) ------------------------------
// Inscrição guardada por aparelho; envio assinado com o par VAPID dos
// secrets da função e payload criptografado (aes128gcm, RFC 8291).
// Sem VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT, o envio é
// pulado em silêncio — inscrição e app funcionam igual.
function vapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = (Deno.env.get("VAPID_PUBLIC_KEY") || "").trim();
  const privateKey = (Deno.env.get("VAPID_PRIVATE_KEY") || "").trim();
  const subject = (Deno.env.get("VAPID_SUBJECT") || "").trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

async function handlePushConfig(body: Record<string, unknown>): Promise<Response> {
  const resolved = await resolveSession(body.session);
  if (!resolved) return json({ ok: false, reason: "session_expired" }, 401);
  const vapid = vapidConfig();
  return json({
    ok: true,
    enabled: Boolean(vapid),
    publicKey: vapid ? vapid.publicKey : null,
  });
}

function validPushKey(value: unknown, expectedBytes: number): string {
  if (typeof value !== "string" || value.length > 256) return "";
  const bytes = base64UrlDecode(value);
  return bytes && bytes.length === expectedBytes ? value : "";
}

async function handlePushSubscribe(
  req: Request,
  body: Record<string, unknown>,
): Promise<Response> {
  const resolved = await resolveSession(body.session);
  if (!resolved) return json({ ok: false, reason: "session_expired" }, 401);
  if (!(await rateAllowed(`owner_push:license:${resolved.licenseId}`, 120, 3600))) {
    return rateLimited();
  }
  const subscription = asRecord(body.subscription);
  const endpoint = typeof subscription.endpoint === "string"
    ? subscription.endpoint.trim()
    : "";
  let endpointUrl: URL | null = null;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    endpointUrl = null;
  }
  const keys = asRecord(subscription.keys);
  const p256dh = validPushKey(keys.p256dh, 65);
  const auth = validPushKey(keys.auth, 16);
  if (
    !endpointUrl || endpointUrl.protocol !== "https:" || endpoint.length > 1024 ||
    !p256dh || !auth
  ) {
    return json(
      {
        ok: false,
        reason: "invalid_subscription",
        message: "Não deu para ativar as notificações neste aparelho.",
      },
      400,
    );
  }
  const res = await restFetch("owner_push_subscriptions?on_conflict=license_id,endpoint", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      license_id: resolved.licenseId,
      account_email: resolved.email || "dono",
      endpoint,
      keys: { p256dh, auth },
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`owner push subscribe failed ${res.status}`);
  await audit(req, "push_subscribed", resolved.licenseId, resolved.email, resolved.loginMethod);
  return json({ ok: true });
}

async function handlePushUnsubscribe(
  body: Record<string, unknown>,
): Promise<Response> {
  const resolved = await resolveSession(body.session);
  if (!resolved) return json({ ok: false, reason: "session_expired" }, 401);
  const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint || endpoint.length > 1024) {
    return json({ ok: false, reason: "invalid_subscription" }, 400);
  }
  // Funcionário remove só a inscrição dele; dono remove qualquer uma da loja.
  const mine = resolved.role !== "dono"
    ? `&account_email=eq.${encodeURIComponent(resolved.email)}`
    : "";
  const res = await restFetch(
    `owner_push_subscriptions?license_id=eq.${resolved.licenseId}&endpoint=eq.${
      encodeURIComponent(endpoint)
    }${mine}`,
    { method: "DELETE", headers: { Prefer: "return=minimal" } },
  );
  if (!res.ok) throw new Error(`owner push unsubscribe failed ${res.status}`);
  return json({ ok: true });
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function vapidAuthorization(endpoint: string): Promise<string | null> {
  const vapid = vapidConfig();
  if (!vapid) return null;
  const publicBytes = base64UrlDecode(vapid.publicKey);
  const privateBytes = base64UrlDecode(vapid.privateKey);
  if (!publicBytes || publicBytes.length !== 65 || publicBytes[0] !== 0x04) return null;
  if (!privateBytes || privateBytes.length !== 32) return null;
  const jwk = {
    kty: "EC",
    crv: "P-256",
    d: vapid.privateKey,
    x: base64UrlEncode(publicBytes.subarray(1, 33)),
    y: base64UrlEncode(publicBytes.subarray(33, 65)),
  };
  const signingKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const claims = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
      sub: vapid.subject,
    })),
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    new TextEncoder().encode(`${header}.${claims}`),
  );
  const jwt = `${header}.${claims}.${base64UrlEncode(new Uint8Array(signature))}`;
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

// Criptografia do payload Web Push (RFC 8291, aes128gcm): ECDH com a
// chave pública do navegador + HKDF com o segredo auth da inscrição.
async function encryptPushPayload(
  payload: string,
  p256dh: string,
  auth: string,
): Promise<Uint8Array | null> {
  const uaPublic = base64UrlDecode(p256dh);
  const authSecret = base64UrlDecode(auth);
  if (!uaPublic || uaPublic.length !== 65 || !authSecret || authSecret.length !== 16) {
    return null;
  }
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  ) as CryptoKeyPair;
  const serverPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", serverKeys.publicKey),
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey },
      serverKeys.privateKey,
      256,
    ),
  );
  const keyInfo = concatBytes(
    new TextEncoder().encode("WebPush: info\0"),
    uaPublic,
    serverPublic,
  );
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(
    salt,
    ikm,
    new TextEncoder().encode("Content-Encoding: aes128gcm\0"),
    16,
  );
  const nonce = await hkdf(
    salt,
    ikm,
    new TextEncoder().encode("Content-Encoding: nonce\0"),
    12,
  );
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plaintext = concatBytes(new TextEncoder().encode(payload), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext),
  );
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
}

// Envia para todos os aparelhos inscritos da loja. Best-effort: falha
// de push nunca derruba ack/sync. Inscrição morta (404/410) é removida.
async function sendPushToLicense(
  licenseId: string,
  payload: { title: string; body: string; url: string },
): Promise<number> {
  if (!vapidConfig()) return 0;
  const res = await restFetch(
    `owner_push_subscriptions?license_id=eq.${licenseId}&select=id,endpoint,keys&limit=20`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`owner push list failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  let sent = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const endpoint = String(row.endpoint || "");
    const keys = asRecord(row.keys);
    try {
      const authorization = await vapidAuthorization(endpoint);
      const encrypted = await encryptPushPayload(
        JSON.stringify(payload),
        String(keys.p256dh || ""),
        String(keys.auth || ""),
      );
      if (!authorization || !encrypted) continue;
      const pushRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: "86400",
          Urgency: "normal",
        },
        body: encrypted,
      });
      if (pushRes.status === 404 || pushRes.status === 410) {
        await restFetch(`owner_push_subscriptions?id=eq.${String(row.id || "")}`, {
          method: "DELETE",
          headers: { Prefer: "return=minimal" },
        }).catch(() => {});
      } else if (pushRes.ok || pushRes.status === 201) {
        sent++;
      } else {
        console.error("push send failed", pushRes.status);
      }
    } catch (err) {
      console.error("push send failed", err);
    }
  }
  return sent;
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
  // Estado anterior para avisar OS que FICOU pronta neste sync (push).
  // Primeira sincronização não avisa nada (não é transição).
  let previousStatus: Map<string, string> | null = null;
  if (vapidConfig()) {
    try {
      const prevRes = await restFetch(
        `owner_shops?license_id=eq.${licenseId}&select=snapshot&limit=1`,
        { method: "GET" },
      );
      if (prevRes.ok) {
        const prevRows = await prevRes.json() as Array<Record<string, unknown>>;
        if (Array.isArray(prevRows) && prevRows.length) {
          const prevSnapshot = sanitizeSnapshot(prevRows[0].snapshot);
          if (prevSnapshot) {
            previousStatus = new Map(
              prevSnapshot.orders.map((o) => [String(o.id || o.code), String(o.status)]),
            );
          }
        }
      }
    } catch (err) {
      console.error("push previous snapshot failed", err);
    }
  }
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
  if (previousStatus) {
    const ready = snapshot.orders.filter(
      (o) =>
        o.status === "PRONTA" &&
        previousStatus!.get(String(o.id || o.code)) !== undefined &&
        previousStatus!.get(String(o.id || o.code)) !== "PRONTA",
    );
    if (ready.length) {
      const codes = ready.slice(0, 3).map((o) => String(o.code)).join(", ");
      await sendPushToLicense(licenseId, {
        title: "OS pronta",
        body: ready.length === 1
          ? `${codes} ficou pronta no PC da loja.`
          : `${ready.length} OS ficaram prontas: ${codes}${ready.length > 3 ? "…" : ""}`,
        url: "/",
      }).catch((err) => console.error("push os pronta failed", err));
    }
  }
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
    email: "",
    permissions: permissionsForPage(ALL_PERMISSIONS),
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
  const rawSnapshot: Snapshot = sanitizeSnapshot(rows[0].snapshot);
  if (!rawSnapshot) {
    return json({ ok: false, reason: "not_synced" }, 403);
  }
  const snapshot = applyPermissionsToSnapshot(rawSnapshot, resolved.permissions);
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
    email: resolved.email,
    permissions: permissionsForPage(resolved.permissions),
    loginMethod: resolved.loginMethod,
    sessionExpiresAt: resolved.expiresAt,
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
    if (body.action === "account_deactivate") return await handleAccountDeactivate(req, body);
    if (body.action === "command_create") return await handleCommandCreate(req, body);
    if (body.action === "command_list") return await handleCommandList(req, body);
    if (body.action === "command_pull") return await handleCommandPull(req, body);
    if (body.action === "command_ack") return await handleCommandAck(req, body);
    if (body.action === "push_config") return await handlePushConfig(body);
    if (body.action === "push_subscribe") return await handlePushSubscribe(req, body);
    if (body.action === "push_unsubscribe") return await handlePushUnsubscribe(body);
    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("owner-panel function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
