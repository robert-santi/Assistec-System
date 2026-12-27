// Backup na nuvem do Assistec System (Fase A).
//
// Roda no projeto Supabase SEPARADO dos dados das lojas (Assistec-Nuvem),
// nunca no projeto de licenças. O programa desktop chama esta função com
// a publishable do projeto (pública); a autenticação real é a assinatura
// Ed25519 da chave de licença, conferida aqui, MAIS a confirmação no
// servidor de licenças de que a chave está ativa neste aparelho. Só então
// a função libera URL assinada (curta) de envio/download dentro da pasta
// daquela loja no bucket privado `backups`.
//
// O arquivo que sobe já vai criptografado pelo programa (AES-256-GCM com
// chave derivada da licença): este servidor nunca vê o banco em claro.
// A chave secret/service_role fica só nos secrets injetados pelo Supabase.
//
// verify_jwt fica desligado no deploy (publishable não é JWT), igual à
// função de licenças. Tabelas/bucket sem policy pública: acesso só por
// esta função com a chave secret.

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

const BUCKET = "backups";
const NAME_RE = /^assistec-backup-\d{8}-\d{6}\.db\.enc$/;
const DEVICE_HASH_RE = /^[0-9a-f]{64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BACKUP_BYTES = 200 * 1024 * 1024; // banco sem fotos; folga enorme
const SIGNED_URL_SECONDS = 600;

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
// nenhum navegador (só o programa desktop); nenhuma origem liberada; o programa desktop e as chamadas servidor->servidor
// não mandam Origin e não são afetados (CORS não é autenticação: quem
// autentica é a assinatura da licença/sessão, conferida no servidor).
const ALLOWED_ORIGINS = new Set([]);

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
    // Backup na nuvem exige chave v2 (com id único): é o id que nomeia a
    // pasta da loja e deriva a chave de criptografia no programa.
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
  deviceLabel: string | null,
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
      device_label: deviceLabel,
    }),
  });
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (data && data.ok === true) return { ok: true };
  const reason = data && typeof data.reason === "string" ? data.reason : "server_error";
  return { ok: false, reason };
}

// ---- Storage (bucket privado, só com a chave secret) ----------------------
function storageHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const secret = secretKey() || "";
  const headers: Record<string, string> = { apikey: secret, ...extra };
  if (!secret.startsWith("sb_secret_")) headers.Authorization = `Bearer ${secret}`;
  return headers;
}

async function storageFetch(path: string, init: RequestInit): Promise<Response> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl || !secretKey()) throw new Error("Supabase server secrets are not configured");
  return fetch(`${baseUrl}/storage/v1/${path}`, {
    ...init,
    headers: storageHeaders((init.headers as Record<string, string>) || {}),
  });
}

type StoredBackup = { name: string; size: number; created_at: string };

async function listBackups(licenseId: string): Promise<StoredBackup[]> {
  const res = await storageFetch(`object/list/${BUCKET}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prefix: `${licenseId}/`,
      limit: 100,
      sortBy: { column: "name", order: "desc" },
    }),
  });
  if (!res.ok) throw new Error(`storage list failed ${res.status}`);
  const rows = await res.json() as Array<Record<string, unknown>>;
  return rows
    .filter((r) => typeof r.name === "string" && NAME_RE.test(r.name as string))
    .map((r) => {
      const meta = (r.metadata || {}) as Record<string, unknown>;
      return {
        name: r.name as string,
        size: Number(meta.size) || 0,
        created_at: String(r.created_at || r.updated_at || ""),
      };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

async function pruneBackups(licenseId: string, keep: number) {
  const all = await listBackups(licenseId);
  const old = all.slice(Math.max(1, Math.min(60, keep || 14)));
  if (old.length === 0) return;
  await storageFetch(`object/${BUCKET}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: old.map((b) => `${licenseId}/${b.name}`) }),
  });
}

// PostgREST só para a RPC de rate limit (tabela edge_rate_limits).
async function restFetch(path: string, init: RequestInit): Promise<Response> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl || !secretKey()) throw new Error("Supabase server secrets are not configured");
  return fetch(`${baseUrl}/rest/v1/${path}`, {
    ...init,
    headers: storageHeaders((init.headers as Record<string, string>) || {}),
  });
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
  if (text.length > 16384) return json({ ok: false, reason: "payload_too_large" }, 413);

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ ok: false, reason: "invalid_json" }, 400);
  }

  // Teto por IP antes de qualquer trabalho caro (assinatura, storage).
  try {
    if (!(await rateAllowed(await ipRateKey("cloud_backup", req), 300, 3600))) {
      return rateLimited();
    }
  } catch (err) {
    console.error("cloud-backup rate check error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }

  const deviceHash = typeof body.device_hash === "string" ? body.device_hash.toLowerCase() : "";
  if (!DEVICE_HASH_RE.test(deviceHash)) {
    return json({ ok: false, reason: "invalid_device" }, 400);
  }
  if (typeof body.key !== "string" || body.key.length > 4096) {
    return json({ ok: false, reason: "invalid_key" }, 400);
  }
  const parsed = await parseAndVerifyKey(body.key);
  if (!parsed.ok) return json({ ok: false, reason: "invalid_key" }, 401);
  const licenseId = (parsed.payload.id as string).toLowerCase();

  const deviceLabel =
    typeof body.device_label === "string" ? body.device_label.slice(0, 120) : null;

  try {
    const active = await confirmLicenseActive(body.key, deviceHash, deviceLabel);
    if (!active.ok) return json({ ok: false, reason: active.reason }, 403);

    // Backup é diário + manual eventual: 120/h por loja cobre listagem,
    // restauração e tentativas repetidas com folga enorme.
    if (!(await rateAllowed(`cloud_backup:license:${licenseId}`, 120, 3600))) {
      return rateLimited();
    }

    const action = String(body.action || "");
    const name = typeof body.name === "string" ? body.name : "";

    // Plano Essencial não envia backup novo; listar/baixar continua
    // liberado para a loja recuperar o que já subiu (downgrade sem perda).
    if (
      (action === "prepare-upload" || action === "confirm-upload") &&
      isEssencialPlan(parsed.payload)
    ) {
      return json({ ok: false, reason: "plan_essencial" }, 403);
    }

    if (action === "prepare-upload") {
      if (!NAME_RE.test(name)) return json({ ok: false, reason: "invalid_name" }, 400);
      const size = Number(body.size) || 0;
      if (size <= 0 || size > MAX_BACKUP_BYTES) {
        return json({ ok: false, reason: "invalid_size" }, 400);
      }
      // Quota de envio: no máximo 20 uploads/dia por loja (o normal é 1
      // diário + manuais), para ninguém encher o bucket com 200MB repetido.
      if (!(await rateAllowed(`cloud_backup_upload:license:${licenseId}`, 20, 86400))) {
        return rateLimited();
      }
      const res = await storageFetch(
        `object/upload/sign/${BUCKET}/${licenseId}/${name}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      if (!res.ok) throw new Error(`sign upload failed ${res.status}`);
      const data = await res.json() as Record<string, unknown>;
      const baseUrl = Deno.env.get("SUPABASE_URL");
      return json({
        ok: true,
        upload_url: `${baseUrl}/storage/v1${String(data.url || "")}`,
      });
    }

    if (action === "confirm-upload") {
      if (!NAME_RE.test(name)) return json({ ok: false, reason: "invalid_name" }, 400);
      const keep = Number(body.keep) || 14;
      await pruneBackups(licenseId, keep);
      return json({ ok: true, backups: await listBackups(licenseId) });
    }

    if (action === "list") {
      return json({ ok: true, backups: await listBackups(licenseId) });
    }

    if (action === "download-url") {
      if (!NAME_RE.test(name)) return json({ ok: false, reason: "invalid_name" }, 400);
      const res = await storageFetch(
        `object/sign/${BUCKET}/${licenseId}/${name}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS }),
        },
      );
      if (!res.ok) return json({ ok: false, reason: "not_found" }, 404);
      const data = await res.json() as Record<string, unknown>;
      const baseUrl = Deno.env.get("SUPABASE_URL");
      return json({
        ok: true,
        download_url: `${baseUrl}/storage/v1${String(data.signedURL || data.signedUrl || "")}`,
      });
    }

    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("cloud-backup function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
