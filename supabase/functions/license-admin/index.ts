// Administração de licenças do Assistec System (Painel de Licenças privado).
//
// Por que existe: o painel dependia do token de administração (Management
// API) do Supabase guardado no cofre do Muse; a página segura passou a
// rejeitar token novo e o conector foi removido (2026-12-29). Esta função
// faz as operações server-side com a chave secret/service_role que já mora
// nos secrets injetados pelo Supabase, sem token de administração fora.
//
// Autenticação: assinatura Ed25519 da chave privada de licenças (cópia
// única local, NUNCA copiada para cá — aqui só entra a chave PÚBLICA, a
// mesma já embutida na função license). Quem chama é o executor local do
// painel, que assina cada pedido; sem a chave privada, ninguém opera.
// Pedido: { v:1, ts, nonce, op, params, sig } onde sig é Ed25519 sobre
// JSON.stringify({v,ts,nonce,op,params}) em base64url. Janela de 5 min e
// nonce de uso único (edge_rate_check com limite 1) contra replay.
// Além disso exige a publishable do projeto no header apikey, igual à
// função license, para filtrar tráfego genérico. verify_jwt desligado no
// deploy (publishable não é JWT; a autenticação real é a assinatura).
//
// Operações: list, register, revoke, reactivate, release (libera PC),
// set_devices e delete_test (apaga só licença de teste descartável, para
// limpeza de homologação). A chave crua nunca passa por aqui: register
// recebe só o SHA-256 da forma canônica, como o gerador já fazia.

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnKgjeDQer/bWBu9k0Fr5SYNp/JnlQwr3heW5+ebw15o=
-----END PUBLIC KEY-----`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{64}$/i;
const OPS = new Set([
  "list",
  "register",
  "revoke",
  "reactivate",
  "release",
  "set_devices",
  "delete_test",
]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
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

function pemToBytes(pem: string): Uint8Array {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64UrlDecode(text: string): Uint8Array | null {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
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

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function restHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const secret = secretKey();
  if (!secret) throw new Error("Supabase server secrets are not configured");
  const headers: Record<string, string> = {
    apikey: secret,
    "Content-Type": "application/json",
    Accept: "application/json",
    ...extra,
  };
  if (!secret.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${secret}`;
  }
  return headers;
}

async function rest(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<unknown> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  if (!baseUrl) throw new Error("SUPABASE_URL is not configured");
  const response = await fetch(`${baseUrl}/rest/v1/${path}`, {
    method,
    headers: restHeaders(extraHeaders),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    console.error(`REST ${method} ${path} failed`, response.status, text.slice(0, 500));
    throw new Error(`rest_${response.status}`);
  }
  return text ? JSON.parse(text) : null;
}

async function nonceFresh(nonce: string): Promise<boolean> {
  // Limite 1 na janela de 10 min: o mesmo nonce nunca opera duas vezes.
  const result = await rest("POST", "rpc/edge_rate_check", {
    p_rate_key: `license_admin:nonce:${(await sha256Hex(nonce)).slice(0, 32)}`,
    p_limit: 1,
    p_window_seconds: 600,
  });
  return result === true;
}

type Params = Record<string, unknown>;

function uuidParam(params: Params, name: string): string | null {
  const value = typeof params[name] === "string" ? (params[name] as string).toLowerCase() : "";
  return UUID_RE.test(value) ? value : null;
}

async function runOp(op: string, params: Params): Promise<Response> {
  if (op === "list") {
    // Campos explícitos: key_hash vai porque o painel reconstrói a chave
    // da cópia e confere o hash localmente (pedido já autenticado pela
    // chave privada); device_hash não sai daqui. Ativações não têm
    // created_at — a ordem é por first_seen_at.
    const licenses = await rest(
      "GET",
      "licenses?select=id,key_hash,customer_name,plan,status,expires_at,max_devices,created_at&order=created_at.desc&limit=500",
    );
    const activations = await rest(
      "GET",
      "activations?select=id,license_id,device_label,app_version,first_seen_at,last_seen_at,revoked_at&order=first_seen_at.desc.nullslast&limit=1000",
    );
    return json({ ok: true, licenses, activations });
  }

  if (op === "register") {
    const id = uuidParam(params, "id");
    const keyHash = typeof params.key_hash === "string" ? params.key_hash.toLowerCase() : "";
    const name = typeof params.customer_name === "string"
      ? params.customer_name.trim().slice(0, 200)
      : "";
    const plan = params.plan === "essencial" || params.plan === "completo" ? params.plan : null;
    const expiresAt = params.expires_at === null
      ? null
      : typeof params.expires_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.expires_at)
      ? params.expires_at
      : undefined;
    const maxDevices = Number.isInteger(params.max_devices) &&
        (params.max_devices as number) >= 1 && (params.max_devices as number) <= 50
      ? params.max_devices
      : 1;
    if (!id || !HASH_RE.test(keyHash) || !name || !plan || expiresAt === undefined) {
      return json({ ok: false, reason: "invalid_params" }, 400);
    }
    const rows = await rest(
      "POST",
      "licenses",
      {
        id,
        key_hash: keyHash,
        customer_name: name,
        plan,
        expires_at: expiresAt,
        max_devices: maxDevices,
      },
      { Prefer: "return=representation" },
    ) as unknown[];
    if (!Array.isArray(rows) || rows.length !== 1) {
      return json({ ok: false, reason: "register_failed" }, 502);
    }
    return json({ ok: true, license: rows[0] });
  }

  if (op === "revoke" || op === "reactivate") {
    const id = uuidParam(params, "id");
    if (!id) return json({ ok: false, reason: "invalid_params" }, 400);
    const rows = await rest(
      "PATCH",
      `licenses?id=eq.${id}`,
      { status: op === "revoke" ? "revoked" : "active" },
      { Prefer: "return=representation" },
    ) as unknown[];
    if (!Array.isArray(rows) || rows.length !== 1) {
      return json({ ok: false, reason: "not_found" }, 404);
    }
    return json({ ok: true, license: rows[0] });
  }

  if (op === "set_devices") {
    const id = uuidParam(params, "id");
    const maxDevices = params.max_devices;
    if (
      !id || !Number.isInteger(maxDevices) ||
      (maxDevices as number) < 1 || (maxDevices as number) > 50
    ) {
      return json({ ok: false, reason: "invalid_params" }, 400);
    }
    const rows = await rest(
      "PATCH",
      `licenses?id=eq.${id}`,
      { max_devices: maxDevices },
      { Prefer: "return=representation" },
    ) as unknown[];
    if (!Array.isArray(rows) || rows.length !== 1) {
      return json({ ok: false, reason: "not_found" }, 404);
    }
    return json({ ok: true, license: rows[0] });
  }

  if (op === "release") {
    const activationId = uuidParam(params, "activation_id");
    if (!activationId) return json({ ok: false, reason: "invalid_params" }, 400);
    const rows = await rest(
      "PATCH",
      `activations?id=eq.${activationId}&revoked_at=is.null`,
      { revoked_at: new Date().toISOString() },
      { Prefer: "return=representation" },
    ) as unknown[];
    if (!Array.isArray(rows) || rows.length !== 1) {
      return json({ ok: false, reason: "not_found" }, 404);
    }
    return json({ ok: true, activation: rows[0] });
  }

  if (op === "delete_test") {
    // Limpeza de homologação: só apaga licença marcada como teste
    // descartável, nunca uma licença de cliente de verdade.
    const id = uuidParam(params, "id");
    if (!id) return json({ ok: false, reason: "invalid_params" }, 400);
    const rows = await rest(
      "GET",
      `licenses?id=eq.${id}&select=id,customer_name`,
    ) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows) || rows.length !== 1) {
      return json({ ok: false, reason: "not_found" }, 404);
    }
    if (!String(rows[0].customer_name || "").startsWith("TESTE DESCARTAVEL")) {
      return json({ ok: false, reason: "not_a_test_license" }, 403);
    }
    await rest("DELETE", `activations?license_id=eq.${id}`);
    await rest("DELETE", `licenses?id=eq.${id}`);
    return json({ ok: true, deleted: id });
  }

  return json({ ok: false, reason: "invalid_op" }, 400);
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return json({ ok: false, reason: "method_not_allowed" }, 405);
  }
  const expectedKey = expectedPublishableKey();
  if (!expectedKey) {
    return json({ ok: false, reason: "server_misconfigured" }, 503);
  }
  if (!timingSafeEqual(req.headers.get("apikey") || "", expectedKey)) {
    return json({ ok: false, reason: "invalid_client" }, 401);
  }

  const text = await req.text();
  if (text.length > 16384) {
    return json({ ok: false, reason: "payload_too_large" }, 413);
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ ok: false, reason: "invalid_json" }, 400);
  }

  const { v, ts, nonce, op, params, sig } = body;
  if (
    v !== 1 || typeof ts !== "number" || typeof nonce !== "string" ||
    nonce.length < 16 || nonce.length > 128 || typeof op !== "string" ||
    !OPS.has(op) || !params || typeof params !== "object" ||
    typeof sig !== "string"
  ) {
    return json({ ok: false, reason: "invalid_request" }, 400);
  }
  if (Math.abs(Date.now() - ts) > 5 * 60 * 1000) {
    return json({ ok: false, reason: "stale_request" }, 401);
  }

  const signature = base64UrlDecode(sig);
  if (!signature || signature.length !== 64) {
    return json({ ok: false, reason: "invalid_signature" }, 401);
  }
  const signedBytes = new TextEncoder().encode(
    JSON.stringify({ v, ts, nonce, op, params }),
  );
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      { name: "Ed25519" },
      await publicKey(),
      signature,
      signedBytes,
    );
  } catch (err) {
    console.error("Ed25519 verify failed", err);
  }
  if (!valid) {
    return json({ ok: false, reason: "invalid_signature" }, 401);
  }

  try {
    if (!(await nonceFresh(nonce))) {
      return json({ ok: false, reason: "replay" }, 401);
    }
    return await runOp(op, params as Params);
  } catch (err) {
    console.error("license-admin error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(handleRequest);
