// Acompanhar OS do Assistec System (Fase B).
//
// Roda no projeto Supabase SEPARADO dos dados das lojas (Assistec-Nuvem),
// igual ao cloud-backup (Fase A). O programa desktop espelha aqui um
// resumo MÍNIMO de cada OS para o cliente acompanhar pelo link público
// acompanhar.assistecsystem.com.br/os/<token> (página estática única no
// Netlify; a loja não cria link nem mexe em hospedagem).
//
// Ações (POST JSON, header apikey = publishable do Assistec-Nuvem):
// - { action: "upsert", licenseKey, deviceHash, orders: [...] }
//     Autenticada: assinatura Ed25519 da chave + confirmação no servidor
//     de licenças de que ela está ativa NESTE aparelho (mesmo padrão do
//     cloud-backup). Grava/atualiza as OS daquela loja. Token que já
//     pertence a outra licença é ignorado (nunca sobrescreve OS alheia).
// - { action: "delete", licenseKey, deviceHash, tokens: [...] }
//     Autenticada, mesmo padrão. Apaga só linhas da própria licença.
// - { action: "get", token }
//     Pública: devolve só o payload daquela OS, ou 404. O token
//     aleatório (24 chars base64url) é a senha do link. Link expirado
//     (90 dias após entrega/cancelamento) devolve 410 e a linha é
//     apagada na leitura (minimização LGPD).
// - { action: "getByCode", token, code }
//     Pública, mas escopada: o token válido identifica a loja e o
//     código só procura OS da MESMA loja ("consultar outro código").
//     Código sozinho nunca consulta: OS-042 é adivinhável entre lojas.
//
// Payload v2 (27/12/2026) sanitizado com whitelist antes de gravar e
// de novo na saída: código, status/etapa, primeiro nome do cliente,
// aparelho (marca/modelo/tipo/cor), IMEI mascarado (4 últimos
// dígitos), acessórios, defeito informado, previsão, loja
// (nome/logo/telefone/endereço/horário) e expiração. Sem preço, sem
// senha do aparelho, sem foto, sem CPF/CNPJ e sem telefone/email do
// cliente. Compatível com o app/página antigos na transição: campos
// novos são opcionais e os antigos (code/status/deviceLabel/
// shopName/shopPhone/forecastAt/updatedAt) continuam no payload.
// A tabela tracking_orders tem RLS ligada e
// nenhuma policy: acesso só por esta função com a chave secret.
//
// verify_jwt fica desligado no deploy (publishable não é JWT), igual às
// funções license e cloud-backup.

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnKgjeDQer/bWBu9k0Fr5SYNp/JnlQwr3heW5+ebw15o=
-----END PUBLIC KEY-----`;

// Servidor de licenças (projeto Assistec-Licenças). A publishable abaixo é
// pública (já vai embutida no programa); ela só filtra tráfego genérico —
// quem autentica é a assinatura da chave + o registro da ativação.
const LICENSE_API_URL =
  "https://jsaefyblivvfbevnsasr.supabase.co/functions/v1/license";
const LICENSE_API_PUBLISHABLE_KEY =
  "sb_publishable_Aew95jJDP0ZpeU9kBvlSxQ_aHmIf3Z6";

const DEVICE_HASH_RE = /^[0-9a-f]{64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// publicToken do programa: randomBytes(18) em base64url = 24 caracteres.
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_ORDERS_PER_CALL = 200;
const MAX_BODY_BYTES = 256 * 1024;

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

type TrackingPayload = {
  v: number;
  code: string;
  status: string;
  stage: number;
  customerFirstName: string;
  deviceLabel: string;
  deviceType: string;
  deviceColor: string;
  imeiMasked: string;
  accessories: string;
  reportedIssue: string;
  shopName: string;
  shopPhone: string;
  shopLogo: string;
  shopAddress: string;
  shopHours: string;
  forecastAt: string | null;
  expiresAt: string | null;
  updatedAt: string;
};

const STATUS_STAGE: Record<string, number> = {
  ABERTA: 0, TRIAGEM: 1, DIAGNOSTICO: 2, AGUARDANDO_APROVACAO: 3,
  AGUARDANDO_PECA: 4, EM_REPARO: 5, CONTROLE_QUALIDADE: 6,
  PRONTA: 7, ENTREGUE: 7, GARANTIA: -1, CANCELADA: -1,
};
const EXPIRY_MS = 90 * 24 * 60 * 60 * 1000;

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
// a página do Acompanhar OS (action get); o programa desktop e as chamadas servidor->servidor
// não mandam Origin e não são afetados (CORS não é autenticação: quem
// autentica é a assinatura da licença/sessão, conferida no servidor).
const ALLOWED_ORIGINS = new Set([
  "https://acompanhar.assistecsystem.com.br",
  "https://acompanhar-assistec.netlify.app",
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

async function parseAndVerifyKey(
  raw: string,
): Promise<{ ok: true; payload: LicensePayload } | { ok: false }> {
  const body = raw
    .toUpperCase()
    .replace(/^\s*AST1-?/, "")
    .replace(/[^A-Z2-7]/g, "");
  const buf = base32Decode(body);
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
    // Acompanhar OS exige chave v2 (com id único): é o id que separa as
    // OS de cada loja na tabela.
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

// Confirma no servidor de licenças que a chave está ativa NESTE aparelho
// (mesma regra de 1 PC por chave). Devolve a razão da recusa, se houver.
async function confirmLicenseActive(
  rawKey: string,
  deviceHash: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const res = await fetch(LICENSE_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: LICENSE_API_PUBLISHABLE_KEY,
    },
    body: JSON.stringify({
      action: "validate",
      key: rawKey,
      device_hash: deviceHash,
    }),
  });
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (data && data.ok === true) return { ok: true };
  const reason = data && typeof data.reason === "string" ? data.reason : "server_error";
  return { ok: false, reason };
}

// ---- Tabela tracking_orders (PostgREST, só com a chave secret) ------------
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

// ---- Sanitização do payload (whitelist) ------------------------------------
function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function cleanLogo(value: unknown): string {
  // Só data URL de imagem pequena; URL externa nunca (a página não
  // carrega imagem de terceiro e logo grande estoura o payload).
  if (typeof value !== "string" || value.length > 48_000) return "";
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    ? value
    : "";
}

function cleanHours(value: unknown): string {
  if (typeof value !== "string" || value.length > 600) return "";
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 7) return "";
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const day of parsed) {
      if (!Array.isArray(day) || day.length !== 5) return "";
      if (day[0] !== 0 && day[0] !== 1) return "";
      if (!time.test(String(day[1])) || !time.test(String(day[2]))) return "";
      if (day[3] !== "" && !time.test(String(day[3]))) return "";
      if (day[4] !== "" && !time.test(String(day[4]))) return "";
    }
    return JSON.stringify(parsed);
  } catch {
    return "";
  }
}

function cleanImeiMasked(value: unknown): string {
  // Aceita só o formato mascarado; IMEI inteiro enviado por engano
  // (app velho/bug) é reduzido aos 4 últimos dígitos aqui.
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  return digits.length >= 4 ? `••• ••• ${digits.slice(-4)}` : "";
}

function sanitizeShop(raw: unknown): Partial<TrackingPayload> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  return {
    shopName: cleanText(o.shopName, 120),
    shopPhone: cleanText(o.shopPhone, 24).replace(/[^\d+()\- ]/g, ""),
    shopLogo: cleanLogo(o.shopLogo),
    shopAddress: cleanText(o.shopAddress, 200),
    shopHours: cleanHours(o.shopHours),
  };
}

function sanitizeOrder(
  raw: unknown,
  shop: Partial<TrackingPayload> = {},
): { token: string; payload: TrackingPayload } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const token = typeof o.token === "string" ? o.token.trim() : "";
  if (!TOKEN_RE.test(token)) return null;
  const status = typeof o.status === "string" ? o.status.trim().toUpperCase() : "";
  if (!OS_STATUSES.has(status)) return null;
  const code = cleanText(o.code, 32).toUpperCase();
  if (!code) return null;
  const updatedAt = cleanIsoDate(o.updatedAt) || new Date().toISOString();
  // Expiração: a que o app mandou; payload antigo de OS encerrada
  // expira 90 dias depois da última atualização (transição).
  let expiresAt = cleanIsoDate(o.expiresAt);
  if (!expiresAt && (status === "ENTREGUE" || status === "CANCELADA")) {
    expiresAt = new Date(new Date(updatedAt).getTime() + EXPIRY_MS).toISOString();
  }
  if (status !== "ENTREGUE" && status !== "CANCELADA") expiresAt = null;
  const own = sanitizeShop(o);
  return {
    token,
    payload: {
      v: 2,
      code,
      status,
      stage: STATUS_STAGE[status] ?? -1,
      // Primeiro nome só: corta no primeiro espaço mesmo se vier inteiro.
      customerFirstName: cleanText(o.customerFirstName, 60).split(" ")[0].slice(0, 30),
      deviceLabel: cleanText(o.deviceLabel, 120),
      deviceType: cleanText(o.deviceType, 40),
      deviceColor: cleanText(o.deviceColor, 60),
      imeiMasked: cleanImeiMasked(o.imeiMasked),
      accessories: cleanText(o.accessories, 200),
      reportedIssue: cleanText(o.reportedIssue, 500),
      shopName: own.shopName || shop.shopName || "Assistência técnica",
      shopPhone: own.shopPhone || shop.shopPhone || "",
      shopLogo: own.shopLogo || shop.shopLogo || "",
      shopAddress: own.shopAddress || shop.shopAddress || "",
      shopHours: own.shopHours || shop.shopHours || "",
      forecastAt: cleanIsoDate(o.forecastAt),
      expiresAt,
      updatedAt,
    },
  };
}

function isExpired(payload: TrackingPayload): boolean {
  return Boolean(
    payload.expiresAt && new Date(payload.expiresAt).getTime() <= Date.now(),
  );
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return req.headers.get("cf-connecting-ip") || first || "unknown";
}

async function ipRateKey(prefix: string, req: Request): Promise<string> {
  // IP nunca vai cru para a tabela de rate limit: só o hash.
  return `${prefix}:ip:${(await sha256Hex(`ip:${clientIp(req)}`)).slice(0, 32)}`;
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

async function authenticate(
  body: Record<string, unknown>,
): Promise<
  | { ok: true; licenseId: string; essencial: boolean }
  | { ok: false; response: Response }
> {
  const deviceHash = typeof body.deviceHash === "string"
    ? body.deviceHash.toLowerCase()
    : "";
  if (!DEVICE_HASH_RE.test(deviceHash)) {
    return { ok: false, response: json({ ok: false, reason: "invalid_device" }, 400) };
  }
  if (typeof body.licenseKey !== "string" || body.licenseKey.length > 4096) {
    return { ok: false, response: json({ ok: false, reason: "invalid_key" }, 400) };
  }
  const parsed = await parseAndVerifyKey(body.licenseKey);
  if (!parsed.ok) {
    return { ok: false, response: json({ ok: false, reason: "invalid_key" }, 401) };
  }
  const active = await confirmLicenseActive(body.licenseKey, deviceHash);
  if (!active.ok) {
    return { ok: false, response: json({ ok: false, reason: active.reason }, 403) };
  }
  return {
    ok: true,
    licenseId: (parsed.payload.id as string).toLowerCase(),
    essencial: isEssencialPlan(parsed.payload),
  };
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

  const action = String(body.action || "");

  try {
    // Leitura pública pelo token (link do cliente). Sem licença: o token
    // aleatório é a credencial, e a resposta é só o payload mínimo.
    if (action === "get" || action === "getByCode") {
      // Leitura pública pelo token: 300/h por IP (cliente abre o link e
      // atualiza algumas vezes; NAT de loja/shopping continua folgado).
      if (!(await rateAllowed(await ipRateKey("tracking_get", req), 300, 3600))) {
        return rateLimited();
      }
      const token = typeof body.token === "string" ? body.token.trim() : "";
      if (!TOKEN_RE.test(token)) {
        return json({ ok: false, reason: "not_found" }, 404);
      }
      const res = await restFetch(
        `tracking_orders?token=eq.${encodeURIComponent(token)}&select=token,license_id,payload,updated_at&limit=1`,
        { method: "GET" },
      );
      if (!res.ok) throw new Error(`tracking get failed ${res.status}`);
      const rows = await res.json() as Array<Record<string, unknown>>;
      if (!Array.isArray(rows) || rows.length === 0) {
        return json({ ok: false, reason: "not_found" }, 404);
      }
      let row = rows[0];
      if (action === "getByCode") {
        // "Consultar outro código": o código só procura dentro da loja
        // do token apresentado — nunca entre lojas.
        const code = cleanText(body.code, 32).toUpperCase();
        if (!code) return json({ ok: false, reason: "not_found" }, 404);
        const byCode = await restFetch(
          `tracking_orders?license_id=eq.${encodeURIComponent(String(row.license_id))}` +
            `&payload->>code=eq.${encodeURIComponent(code)}` +
            `&select=token,license_id,payload,updated_at&limit=1`,
          { method: "GET" },
        );
        if (!byCode.ok) throw new Error(`tracking getByCode failed ${byCode.status}`);
        const found = await byCode.json() as Array<Record<string, unknown>>;
        if (!Array.isArray(found) || found.length === 0) {
          return json({ ok: false, reason: "not_found" }, 404);
        }
        row = found[0];
      }
      // Re-sanitiza na saída também: mesmo que algo estranho tenha sido
      // gravado, a página pública só recebe os campos da whitelist.
      const clean = sanitizeOrder({
        token: String(row.token || token),
        ...(row.payload as object),
      });
      if (!clean) return json({ ok: false, reason: "not_found" }, 404);
      if (isExpired(clean.payload)) {
        // Link vencido: apaga a linha (não guarda dado pessoal além do
        // prazo) e responde 410 para a página explicar.
        await restFetch(
          `tracking_orders?token=eq.${encodeURIComponent(clean.token)}`,
          { method: "DELETE", headers: { Prefer: "return=minimal" } },
        ).catch(() => null);
        return json({ ok: false, reason: "expired" }, 410);
      }
      return json({ ok: true, order: clean.payload });
    }

    if (action === "upsert" || action === "delete") {
      // Escrita vem do programa da loja: teto por IP antes da autenticação
      // e por loja depois (mudança de OS espelha na hora; 600/h é folga).
      if (!(await rateAllowed(await ipRateKey("tracking_write", req), 1200, 3600))) {
        return rateLimited();
      }
      const auth = await authenticate(body);
      if (!auth.ok) return auth.response;
      const licenseId = auth.licenseId;
      if (!(await rateAllowed(`tracking_write:license:${licenseId}`, 600, 3600))) {
        return rateLimited();
      }

      if (action === "delete") {
        const tokens = (Array.isArray(body.tokens) ? body.tokens : [])
          .filter((t): t is string => typeof t === "string" && TOKEN_RE.test(t.trim()))
          .map((t) => t.trim())
          .slice(0, MAX_ORDERS_PER_CALL);
        if (tokens.length === 0) return json({ ok: true, deleted: 0 });
        const list = tokens.map((t) => `"${t}"`).join(",");
        const res = await restFetch(
          `tracking_orders?token=in.(${list})&license_id=eq.${licenseId}`,
          { method: "DELETE", headers: { Prefer: "return=representation" } },
        );
        if (!res.ok) throw new Error(`tracking delete failed ${res.status}`);
        const rows = await res.json().catch(() => []) as unknown[];
        return json({ ok: true, deleted: Array.isArray(rows) ? rows.length : 0 });
      }

      // Plano Essencial não espelha OS nova; apagar continua liberado.
      if (auth.essencial) {
        return json({ ok: false, reason: "plan_essencial" }, 403);
      }

      // upsert
      const rawOrders = Array.isArray(body.orders) ? body.orders : [];
      if (rawOrders.length > MAX_ORDERS_PER_CALL) {
        return json({ ok: false, reason: "too_many_orders" }, 400);
      }
      const shop = sanitizeShop(body.shop);
      const orders = rawOrders
        .map((raw) => sanitizeOrder(raw, shop))
        .filter((o): o is { token: string; payload: TrackingPayload } => o !== null);
      if (orders.length === 0) {
        return json({ ok: true, saved: 0, skipped: rawOrders.length });
      }

      // Token que já é de outra licença nunca é sobrescrito.
      const list = orders.map((o) => `"${o.token}"`).join(",");
      const existingRes = await restFetch(
        `tracking_orders?token=in.(${list})&select=token,license_id`,
        { method: "GET" },
      );
      if (!existingRes.ok) throw new Error(`tracking lookup failed ${existingRes.status}`);
      const existing = await existingRes.json() as Array<Record<string, unknown>>;
      const foreign = new Set(
        (Array.isArray(existing) ? existing : [])
          .filter((r) => String(r.license_id || "").toLowerCase() !== licenseId)
          .map((r) => String(r.token || "")),
      );
      const mine = orders.filter((o) => !foreign.has(o.token));
      if (mine.length === 0) {
        return json({ ok: true, saved: 0, skipped: orders.length });
      }

      const now = new Date().toISOString();
      const res = await restFetch("tracking_orders?on_conflict=token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(
          mine.map((o) => ({
            token: o.token,
            license_id: licenseId,
            payload: o.payload,
            updated_at: now,
          })),
        ),
      });
      if (!res.ok) throw new Error(`tracking upsert failed ${res.status}`);
      return json({
        ok: true,
        saved: mine.length,
        skipped: orders.length - mine.length,
      });
    }

    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("tracking function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
