// Validação online de licenças do Assistec System.
//
// O programa desktop chama esta função com a chave publishable do projeto
// (pública). Ela NÃO é a autenticação da licença: para action=validate, a
// autenticação real é a assinatura Ed25519 da chave de licença, conferida
// aqui antes de qualquer consulta. A chave secret/service_role fica só nos
// secrets injetados pelo Supabase e nunca vai no programa/instalador.
//
// verify_jwt fica desligado no deploy porque a publishable atual não é um
// JWT e o trial precisa funcionar antes de existir licença. A função exige
// a publishable do projeto no header apikey para filtrar tráfego genérico,
// valida device_hash, confere a assinatura e só então chama RPCs que só o
// service_role pode executar. As tabelas têm RLS sem policies para anon.
// A action panel_validate (login do Painel do dono) dispensa device_hash:
// confere assinatura + status sem criar ativação nenhuma.

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnKgjeDQer/bWBu9k0Fr5SYNp/JnlQwr3heW5+ebw15o=
-----END PUBLIC KEY-----`;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DEVICE_HASH_RE = /^[0-9a-f]{64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
// nenhum navegador (só o programa desktop e as funções do Assistec-Nuvem); as origens do painel ficam liberadas por precaução; o programa desktop e as chamadas servidor->servidor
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
    // Versões antigas podem injetar a chave crua em vez de JSON.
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

function cleanShortText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().slice(0, max);
  return cleaned || null;
}

function normalizeLicenseKey(raw: string): { body: string; canonical: string } {
  // Mesma normalização do programa e do gerador: maiúsculas, prefixo AST1
  // opcional na entrada e só caracteres base32. O hash usa a forma canônica
  // AST1-<corpo sem agrupamento>, então hífens/caixa não mudam a identidade.
  const body = raw
    .toUpperCase()
    .replace(/^\s*AST1-?/, "")
    .replace(/[^A-Z2-7]/g, "");
  return { body, canonical: `AST1-${body}` };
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
): Promise<{ ok: true; payload: LicensePayload; canonical: string } | { ok: false }> {
  const { body, canonical } = normalizeLicenseKey(raw);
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
    const idOk = payload.v >= 2 ? UUID_RE.test(payload.id || "") : true;
    if (
      !idOk ||
      typeof payload.n !== "string" ||
      !payload.n ||
      typeof payload.p !== "string" ||
      typeof payload.i !== "string" ||
      (payload.e !== null && !/^\d{4}-\d{2}-\d{2}$/.test(payload.e || ""))
    ) {
      return { ok: false };
    }
    return { ok: true, payload, canonical };
  } catch {
    return { ok: false };
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function callRpc(name: string, params: Record<string, unknown>): Promise<unknown> {
  const baseUrl = Deno.env.get("SUPABASE_URL");
  const secret = secretKey();
  if (!baseUrl || !secret) throw new Error("Supabase server secrets are not configured");

  const headers: Record<string, string> = {
    apikey: secret,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  // Chaves secret novas (sb_secret_...) vão só no apikey. A service_role
  // legada é JWT e também precisa ir como Bearer para o PostgREST.
  if (!secret.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${secret}`;
  }

  const response = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });
  const text = await response.text();
  if (!response.ok) {
    console.error(`RPC ${name} failed`, response.status, text.slice(0, 500));
    throw new Error(`RPC ${name} failed with ${response.status}`);
  }
  return text ? JSON.parse(text) : null;
}

// Rate limit persistente (tabela edge_rate_limits, migration
// 20261223-assistec-licencas-rate-limit.sql). Erro na checagem propaga e
// a chamada é recusada (fail-closed). Limites generosos: a loja sincroniza
// o painel a cada 2 min e cada sync/backup/tracking reconfirma a licença
// aqui, então validate é limitado por aparelho (nunca por IP: as chamadas
// internas chegam pelo IP compartilhado das Edge Functions).
async function rateAllowed(
  rateKey: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const result = await callRpc("edge_rate_check", {
    p_rate_key: rateKey,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  return result === true;
}

function rateLimited(): Response {
  return json({ ok: false, reason: "rate_limited" }, 429);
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

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return json({ ok: true });
  if (req.method !== "POST") {
    return json({ ok: false, reason: "method_not_allowed" }, 405);
  }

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
  if (text.length > 8192) {
    return json({ ok: false, reason: "payload_too_large" }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ ok: false, reason: "invalid_json" }, 400);
  }

  const deviceLabel = cleanShortText(body.device_label, 120);
  const appVersion = cleanShortText(body.app_version, 40);

  try {
    // Status mínimo pelo license_id, para o dashboard do painel do
    // administrador reconferir a licença a cada atualização e derrubar a
    // sessão se ela foi revogada/venceu. Sem nome/plano/validade na
    // resposta; quem chama é a função owner-panel (servidor a servidor).
    if (body.action === "panel_status") {
      const licenseId = typeof body.license_id === "string"
        ? body.license_id.toLowerCase()
        : "";
      if (!UUID_RE.test(licenseId)) {
        return json({ ok: false, reason: "not_found" }, 400);
      }
      // Dashboard atualiza a cada 1 min por aparelho: 1200/h por loja.
      if (!(await rateAllowed(`panel_status:license:${licenseId}`, 1200, 3600))) {
        return rateLimited();
      }
      const result = await callRpc("panel_license_status", {
        p_license_id: licenseId,
      });
      return json(result);
    }

    // Login do Painel do dono (navegador/celular, sem o PC da loja):
    // confere assinatura + status no banco SEM deviceHash e sem criar
    // ativação. Quem chama é a Edge Function owner-panel (Assistec-Nuvem),
    // que emite a sessão curta do painel a partir desta resposta.
    if (body.action === "panel_validate") {
      if (typeof body.key !== "string" || body.key.length > 4096) {
        return json({ ok: false, reason: "invalid_key" }, 400);
      }
      const parsed = await parseAndVerifyKey(body.key);
      // Painel exige chave v2 (com id único): é o id que separa os dados
      // de cada loja no Assistec-Nuvem.
      if (!parsed.ok || !UUID_RE.test(parsed.payload.id || "")) {
        return json({ ok: false, reason: "invalid_key" }, 401);
      }
      // Validade embutida na chave (além da do banco, conferida na RPC).
      if (parsed.payload.e !== null) {
        const today = new Date().toISOString().slice(0, 10);
        if (parsed.payload.e < today) {
          return json({ ok: false, reason: "expired", expires_at: parsed.payload.e });
        }
      }
      const keyHash = await sha256Hex(parsed.canonical);
      // Login do painel: o owner-panel já limita por chave+IP; aqui é a
      // segunda trava, por chave (120/h é muito acima do uso legítimo).
      if (!(await rateAllowed(`panel_validate:key:${keyHash}`, 120, 3600))) {
        return rateLimited();
      }
      const result = await callRpc("panel_validate_license", {
        p_key_hash: keyHash,
      }) as Record<string, unknown> | null;
      // O id do banco tem que ser o mesmo id assinado na chave.
      if (
        result && result.ok === true &&
        String(result.license_id || "").toLowerCase() !==
          (parsed.payload.id as string).toLowerCase()
      ) {
        return json({ ok: false, reason: "not_found" });
      }
      return json(result);
    }

    const deviceHash = typeof body.device_hash === "string" ? body.device_hash.toLowerCase() : "";
    if (!DEVICE_HASH_RE.test(deviceHash)) {
      return json({ ok: false, reason: "invalid_device" }, 400);
    }

    if (body.action === "trial") {
      // Trial cria linha no banco: teto por IP (30/h), por aparelho
      // (60/h) e global (2000/dia) para a tabela não crescer sem limite
      // com device_hash inventado. Uso legítimo é 1 aparelho por loja.
      if (!(await rateAllowed(await ipRateKey("trial", req), 30, 3600))) {
        return rateLimited();
      }
      if (!(await rateAllowed(`trial:device:${deviceHash}`, 60, 3600))) {
        return rateLimited();
      }
      if (!(await rateAllowed("trial:global", 2000, 86400))) {
        return rateLimited();
      }
      const result = await callRpc("register_trial", { p_device_hash: deviceHash });
      const trial = result && typeof result === "object" ? result as Record<string, unknown> : {};
      return json({ ok: true, ...trial });
    }

    if (body.action === "validate") {
      if (typeof body.key !== "string" || body.key.length > 4096) {
        return json({ ok: false, reason: "invalid_key" }, 400);
      }
      const parsed = await parseAndVerifyKey(body.key);
      if (!parsed.ok) {
        return json({ ok: false, reason: "invalid_key" }, 401);
      }
      const keyHash = await sha256Hex(parsed.canonical);
      // 600/h por aparelho: painel sincroniza a cada 2 min (30/h) e cada
      // mudança de OS/backup reconfirma aqui; folga grande para loja cheia.
      if (!(await rateAllowed(`validate:device:${deviceHash}`, 600, 3600))) {
        return rateLimited();
      }
      const result = await callRpc("validate_license", {
        p_key_hash: keyHash,
        p_device_hash: deviceHash,
        p_device_label: deviceLabel,
        p_app_version: appVersion,
      });
      return json(result);
    }

    return json({ ok: false, reason: "invalid_action" }, 400);
  } catch (err) {
    console.error("license function error", err);
    return json({ ok: false, reason: "server_error" }, 502);
  }
}

Deno.serve(async (req: Request) => withCors(req, await handleRequest(req)));
