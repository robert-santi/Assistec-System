// Testes das Fases B+C+D do App Assistec System (31/12/2026), sem rede
// e sem tocar na nuvem real:
// 1) Edge Function com Supabase/licenças falsos em memória: fila de
//    comandos (whitelist, idempotência, isolamento, permissões do
//    funcionário, venda), dashboard filtrado e push Web Push de verdade
//    (VAPID assinado + payload aes128gcm decriptado aqui como o
//    navegador faria).
// 2) Aplicação no PC com banco SQLite temporário: cliente/OS/status
//    com conflito/anotação/venda com baixa e recusas claras.
//
// Rodar: npx tsx scripts/test-app-commands.ts
import {
  generateKeyPairSync,
  sign as cryptoSign,
  randomUUID,
  createECDH,
  hkdfSync,
  createDecipheriv,
  verify as cryptoVerify,
  createPublicKey,
} from "node:crypto";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import vm from "node:vm";
import { transformSync } from "esbuild";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}
function eq(name: string, actual: unknown, expected: unknown) {
  check(name, actual === expected, `esperado ${String(expected)}, veio ${String(actual)}`);
}
type Row = Record<string, unknown>;

// ---------- Edge com nuvem falsa ----------
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const testPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function makeKey(id: string, name: string, plan: string): string {
  const payload = Buffer.from(
    JSON.stringify({ v: 2, id, n: name, p: plan, i: "2026-12-01", e: null })
  );
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length);
  const signature = cryptoSign(null, payload, privateKey);
  const body = base32Encode(Buffer.concat([len, payload, signature]));
  return "AST1-" + (body.match(/.{1,5}/g) || []).join("-");
}
const shopA = { id: randomUUID(), name: "Loja A Fictícia" };
const shopB = { id: randomUUID(), name: "Loja B Fictícia" };
const keyA = makeKey(shopA.id, shopA.name, "completo");
const keyB = makeKey(shopB.id, shopB.name, "completo");
const licenseRegistry = new Map([
  [keyA, { licenseId: shopA.id, status: "active" }],
  [keyB, { licenseId: shopB.id, status: "active" }],
]);
const tables: Record<string, Row[]> = {
  owner_shops: [],
  owner_accounts: [],
  owner_sessions: [],
  owner_audit_log: [],
  owner_commands: [],
  owner_push_subscriptions: [],
};
const rateCounters = new Map<string, number>();
// Push capturado (endpoint falso do navegador).
const pushSent: Array<{ url: string; headers: Record<string, string>; body: Buffer }> = [];
const PUSH_ENDPOINT = "https://push.exemplo.test/enviar/abc123";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (url.startsWith("https://push.exemplo.test/")) {
    pushSent.push({
      url,
      headers: (init.headers || {}) as Record<string, string>,
      body: Buffer.from(init.body as Uint8Array),
    });
    return new Response(null, { status: 201 });
  }
  const body = init.body ? JSON.parse(String(init.body)) : {};
  if (url.includes("jsaefyblivvfbevnsasr")) {
    if (body.action === "panel_status") {
      const found = [...licenseRegistry.values()].find(
        (v) => v.licenseId === body.license_id
      );
      return jsonResponse(
        found && found.status === "active"
          ? { ok: true }
          : { ok: false, reason: "revoked" }
      );
    }
    const found = licenseRegistry.get(body.key);
    if (!found || found.status !== "active")
      return jsonResponse({ ok: false, reason: "not_found" });
    if (body.action === "panel_validate")
      return jsonResponse({ ok: true, license_id: found.licenseId });
    return jsonResponse({ ok: true });
  }
  const parsed = new URL(url);
  const path = parsed.pathname.replace("/rest/v1/", "");
  const method = (init.method || "GET").toUpperCase();
  if (path.startsWith("rpc/")) {
    const key = `${path}:${body.p_attempt_key || body.p_rate_key}`;
    const count = (rateCounters.get(key) || 0) + 1;
    rateCounters.set(key, count);
    return jsonResponse(count <= Number(body.p_limit));
  }
  const rows = tables[path];
  if (!rows) return jsonResponse({ message: `tabela falsa desconhecida ${path}` }, 404);
  const filters: Array<[string, string, string]> = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    if (["select", "limit", "on_conflict", "order"].includes(k)) continue;
    const [op, ...rest] = v.split(".");
    filters.push([k, op, rest.join(".")]);
  }
  const matches = (row: Row) =>
    filters.every(([k, op, v]) =>
      op === "eq"
        ? String(row[k]) === v
        : op === "is" && v === "null"
          ? row[k] == null
          : false
    );
  const prefer = String((init.headers as Record<string, string>)?.Prefer || "");
  if (method === "GET") {
    const limit = Number(parsed.searchParams.get("limit") || 1000);
    let found = rows.filter(matches);
    const order = parsed.searchParams.get("order") || "";
    if (order.startsWith("created_at.")) {
      found = [...found].sort((a, b) =>
        String(a.created_at).localeCompare(String(b.created_at))
      );
      if (order.endsWith(".desc")) found.reverse();
    }
    return jsonResponse(found.slice(0, limit));
  }
  if (method === "POST") {
    const conflict = parsed.searchParams.get("on_conflict");
    let row: Row;
    if (conflict) {
      const keys = conflict.split(",");
      const idx = rows.findIndex((r) =>
        keys.every((k) => String(r[k]) === String(body[k]))
      );
      if (idx >= 0) {
        rows[idx] = { ...rows[idx], ...body };
        row = rows[idx];
      } else {
        row = { id: randomUUID(), created_at: new Date().toISOString(), ...body };
        rows.push(row);
      }
    } else {
      // Unique (license_id, client_id) de verdade, como no Postgres.
      if (
        path === "owner_commands" &&
        rows.some(
          (r) => r.license_id === body.license_id && r.client_id === body.client_id
        )
      ) {
        return jsonResponse({ message: "duplicate key" }, 409);
      }
      row = {
        id: randomUUID(),
        created_at: new Date(Date.now() + rows.length).toISOString(),
        revoked_at: null,
        ...body,
      };
      rows.push(row);
    }
    return prefer.includes("return=representation")
      ? jsonResponse([row], 201)
      : new Response(null, { status: 201 });
  }
  if (method === "PATCH") {
    const changed: Row[] = [];
    for (const row of rows) {
      if (matches(row)) {
        Object.assign(row, body);
        changed.push(row);
      }
    }
    return prefer.includes("return=representation")
      ? jsonResponse(changed)
      : new Response(null, { status: 204 });
  }
  if (method === "DELETE") {
    tables[path] = rows.filter((row) => !matches(row));
    return new Response(null, { status: 204 });
  }
  return jsonResponse({ message: "método não suportado no fake" }, 405);
}

// VAPID de teste: par P-256 gerado aqui, só neste processo.
const vapid = generateKeyPairSync("ec", { namedCurve: "P-256" });
const vapidJwk = vapid.privateKey.export({ format: "jwk" }) as {
  x: string;
  y: string;
  d: string;
};
const vapidPublic = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.from(vapidJwk.x, "base64url"),
  Buffer.from(vapidJwk.y, "base64url"),
]).toString("base64url");

const edgeSource = readFileSync(
  join(process.cwd(), "supabase/functions/owner-panel/index.ts"),
  "utf8"
)
  .replace(/-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/, testPem.trim())
  .replace(/Deno\.serve\(.*\);?\s*$/, "");
const { code } = transformSync(edgeSource, { loader: "ts", format: "cjs" });
const context = vm.createContext({
  console,
  crypto: globalThis.crypto,
  fetch: fakeFetch,
  Request,
  Response,
  Headers,
  URL,
  TextEncoder,
  TextDecoder,
  atob,
  btoa,
  setTimeout,
  clearTimeout,
  Deno: {
    env: {
      get: (name: string) =>
        ({
          SUPABASE_URL: "https://nuvem.test",
          SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "pub-test" }),
          SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_test" }),
          VAPID_PUBLIC_KEY: vapidPublic,
          VAPID_PRIVATE_KEY: vapidJwk.d,
          VAPID_SUBJECT: "mailto:dono@lojaa.test",
        })[name] || null,
    },
  },
});
vm.runInContext(code + "\n;globalThis.__handle = handleRequest;", context);
const handle = (
  context as unknown as { __handle: (req: Request) => Promise<Response> }
).__handle;

async function call(body: Record<string, unknown>, ip = "203.0.113.10") {
  const res = await handle(
    new Request("https://painel.test/owner-panel", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: "pub-test",
        "x-forwarded-for": ip,
        origin: "https://painel.assistecsystem.com.br",
      },
      body: JSON.stringify(body),
    })
  );
  const data = (await res.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  return { status: res.status, data };
}

const deviceHash = "a".repeat(64);
function snapshotFor(name: string, osStatus = "EM_REPARO") {
  return {
    shop: { name, phone: "(51) 90000-0000" },
    orders: [
      {
        id: "os1",
        code: "OS-001",
        status: osStatus,
        customerName: "Cliente Fictício",
        deviceLabel: "Samsung Galaxy",
        total: 300,
        balance: 120,
        forecastAt: null,
        createdAt: "2026-12-20T10:00:00.000Z",
        updatedAt: "2026-12-31T10:00:00.000Z",
      },
    ],
    cash: {
      open: true,
      openedAt: "2026-12-31T08:00:00.000Z",
      todaySales: 350,
      todayReceived: 350,
      todayByMethod: { PIX: 350 },
      last7Sales: 350,
      last30Sales: 350,
      recentSales: [],
      recentMovements: [],
    },
    stock: {
      totalProducts: 1,
      lowCount: 0,
      items: [{ id: "p1", name: "Capa", sku: "CAPA1", stock: 10, minStock: 2, price: 30 }],
    },
    reports: {
      periodDays: 90,
      sales: [{ date: "2026-12-31", total: 350, method: "PIX", seller: "Ana", commissionPercent: 10 }],
      receipts: [],
      salesTruncated: false,
      receiptsTruncated: false,
      os: {
        byStatus: [{ status: osStatus, count: 1, total: 300, balance: 120 }],
        openCount: 1,
        readyCount: 0,
        lateCount: 0,
        openedInPeriod: 1,
        deliveredInPeriod: 0,
        avgRepairHours: null,
        avgRepairCount: 0,
        daily: [],
      },
      stock: { retailValue: 300, units: 10, totalProducts: 1, lowCount: 0, outCount: 0, soldQtyInPeriod: 0, topSold: [] },
      finance: {
        receivableOrders: 120,
        receivableOpenSales: 0,
        receivableTotal: 120,
        payableOpen: 0,
        payableOverdue: 0,
        payableNext30: 0,
        upcomingPayables: [],
      },
    },
    syncedAt: new Date().toISOString(),
  };
}

async function edgeTests() {
  eq("sync A", (await call({ action: "sync", licenseKey: keyA, deviceHash, snapshot: snapshotFor(shopA.name) })).status, 200);
  eq("sync B", (await call({ action: "sync", licenseKey: keyB, deviceHash, snapshot: snapshotFor(shopB.name) })).status, 200);
  eq(
    "cadastro dono A",
    (await call({ action: "account_register", licenseKey: keyA, deviceHash, email: "dono@lojaa.test", password: "SenhaForte123" })).status,
    200
  );
  // Funcionário: OS + clientes, sem vendas/financeiro/estoque.
  const regFunc = await call({
    action: "account_register",
    licenseKey: keyA,
    deviceHash,
    email: "func@lojaa.test",
    password: "SenhaFunc123",
    role: "funcionario",
    permissions: { os: true, clientes: true, estoque: false, vendas: false, financeiro: false },
  });
  eq("cadastro funcionário", regFunc.status, 200);
  const emailDonoComoFunc = await call({
    action: "account_register",
    licenseKey: keyA,
    deviceHash,
    email: "dono@lojaa.test",
    password: "SenhaFunc123",
    role: "funcionario",
    permissions: {},
  });
  eq("email do dono não vira funcionário", emailDonoComoFunc.status, 409);

  const loginDono = await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaForte123" });
  const sessionDono = String(loginDono.data?.session);
  check("login dono com permissões da página", (loginDono.data?.permissions as Row)?.finance === true);
  const loginFunc = await call({ action: "login_email", email: "func@lojaa.test", password: "SenhaFunc123" });
  eq("login funcionário", loginFunc.status, 200);
  eq("papel funcionário", loginFunc.data?.role, "funcionario");
  check("funcionário sem finance", (loginFunc.data?.permissions as Row)?.finance === false);
  const sessionFunc = String(loginFunc.data?.session);

  // Dashboard do funcionário filtrado no servidor.
  const dashFunc = await call({ action: "dashboard", session: sessionFunc });
  const dashJson = JSON.stringify(dashFunc.data);
  eq("dashboard func: caixa zerado", (dashFunc.data?.cash as Row)?.todaySales, 0);
  eq("dashboard func: estoque vazio", ((dashFunc.data?.stock as Row)?.items as unknown[])?.length, 0);
  eq("dashboard func: OS sem valor", ((dashFunc.data?.orders as Row[])?.[0])?.total, 0);
  check("dashboard func: sem financeiro", !dashJson.includes("receivableTotal\":120"));
  const dashDono = await call({ action: "dashboard", session: sessionDono });
  eq("dashboard dono: caixa cheio", (dashDono.data?.cash as Row)?.todaySales, 350);

  // Comando cliente com campos proibidos plantados: whitelist descarta.
  const cmdCliente = {
    clientId: "cmd-cliente-0001",
    type: "create_customer",
    payload: {
      name: "Maria Fictícia",
      phone: "(51) 99999-0000",
      document: "123.456.789-00",
      unlockCode: "9876",
      photo: "data:image/png;base64,AAAA",
      imei: "123456789012345",
      cost: 10,
    },
  };
  const created = await call({ action: "command_create", session: sessionFunc, command: cmdCliente });
  eq("funcionário cria cliente", created.status, 200);
  const storedPayload = JSON.stringify(tables.owner_commands[0].payload);
  for (const proibido of ["123.456.789-00", "9876", "base64", "123456789012345", "cost"]) {
    check(`payload sem ${proibido}`, !storedPayload.includes(proibido));
  }
  const again = await call({ action: "command_create", session: sessionFunc, command: cmdCliente });
  eq(
    "idempotente: mesmo comando",
    (again.data?.command as Row)?.id,
    (created.data?.command as Row)?.id
  );
  eq("idempotente: uma linha só", tables.owner_commands.length, 1);

  // OS no formato exato da página + alias antigo normalizado.
  const cmdOs = await call({
    action: "command_create",
    session: sessionFunc,
    command: {
      clientId: "cmd-os-00000001",
      type: "create_order",
      payload: {
        customerName: "Maria Fictícia",
        deviceBrand: "Samsung",
        deviceModel: "Galaxy A54",
        reportedIssue: "Tela quebrada",
        total: 450,
        unlockCode: "1111",
      },
    },
  });
  eq("create_order da página", cmdOs.status, 200);
  const cmdStatus = await call({
    action: "command_create",
    session: sessionDono,
    command: {
      clientId: "cmd-status-0001",
      type: "update_order_status",
      payload: { orderId: "os1", orderCode: "OS-001", status: "PRONTA" },
      baseUpdatedAt: "2026-12-31T10:00:00.000Z",
    },
  });
  eq("update_order_status com baseUpdatedAt", cmdStatus.status, 200);
  const statusPayload = tables.owner_commands.find(
    (c) => c.client_id === "cmd-status-0001"
  )?.payload as Row;
  eq("baseUpdatedAt guardado no payload", statusPayload?.baseUpdatedAt, "2026-12-31T10:00:00.000Z");
  const alias = await call({
    action: "command_create",
    session: sessionDono,
    command: {
      clientId: "cmd-nota-000001",
      type: "add_os_note",
      payload: { osId: "os1", osCode: "OS-001", note: "Cliente ligou" },
    },
  });
  eq("alias add_os_note aceito", alias.status, 200);
  eq(
    "alias normalizado",
    tables.owner_commands.find((c) => c.client_id === "cmd-nota-000001")?.type,
    "add_order_note"
  );

  // Venda: funcionário sem permissão é recusado; dono vende.
  const salePayload = {
    items: [{ productId: "p1", description: "Capa", qty: 2, unitPrice: 30, cost: 7 }],
    discount: 10,
    payments: [
      { method: "PIX", amount: 30 },
      { method: "DINHEIRO", amount: 20 },
    ],
  };
  const saleFunc = await call({
    action: "command_create",
    session: sessionFunc,
    command: { clientId: "cmd-venda-func1", type: "create_sale", payload: salePayload },
  });
  eq("funcionário sem vendas recusado", saleFunc.status, 403);
  const saleBad = await call({
    action: "command_create",
    session: sessionDono,
    command: {
      clientId: "cmd-venda-ruim1",
      type: "create_sale",
      payload: { ...salePayload, payments: [{ method: "PIX", amount: 10 }] },
    },
  });
  eq("venda com pagamento faltando recusada", saleBad.status, 400);
  const saleMethod = await call({
    action: "command_create",
    session: sessionDono,
    command: {
      clientId: "cmd-venda-ruim2",
      type: "create_sale",
      payload: { ...salePayload, payments: [{ method: "BOLETO", amount: 50 }] },
    },
  });
  eq("venda com forma inválida recusada", saleMethod.status, 400);
  const saleOk = await call({
    action: "command_create",
    session: sessionDono,
    command: { clientId: "cmd-venda-00001", type: "create_sale", payload: salePayload },
  });
  eq("venda do dono na fila", saleOk.status, 200);
  check(
    "venda sem custo no payload",
    !JSON.stringify(tables.owner_commands.find((c) => c.client_id === "cmd-venda-00001")?.payload).includes("cost")
  );

  // Pull isolado por loja + ordem + ack só da própria licença.
  const pullB = await call({ action: "command_pull", licenseKey: keyB, deviceHash });
  eq("pull loja B vazio", (pullB.data?.commands as unknown[])?.length, 0);
  const pullA = await call({ action: "command_pull", licenseKey: keyA, deviceHash });
  const pulled = pullA.data?.commands as Row[];
  eq("pull A traz 5 pendentes", pulled.length, 5);
  eq("pull ordem: cliente primeiro", pulled[0].type, "create_customer");
  const ackWrongShop = await call({
    action: "command_ack",
    licenseKey: keyB,
    deviceHash,
    results: [{ id: pulled[0].id, status: "applied", result: { customerId: "x" } }],
  });
  eq("ack de outra loja não atualiza", ackWrongShop.data?.updated, 0);

  // Push: inscrição do dono e envio no ack (decriptado como navegador).
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const uaPublic = ua.getPublicKey();
  const authSecret = Buffer.from("0123456789abcdef");
  const pushConfig = await call({ action: "push_config", session: sessionDono });
  eq("push_config habilitado", pushConfig.data?.enabled, true);
  eq("push_config chave pública", pushConfig.data?.publicKey, vapidPublic);
  const subscribe = await call({
    action: "push_subscribe",
    session: sessionDono,
    subscription: {
      endpoint: PUSH_ENDPOINT,
      keys: {
        p256dh: uaPublic.toString("base64url"),
        auth: authSecret.toString("base64url"),
      },
    },
  });
  eq("push_subscribe", subscribe.status, 200);

  const ack = await call({
    action: "command_ack",
    licenseKey: keyA,
    deviceHash,
    results: [
      { id: pulled[0].id, status: "applied", result: { customerId: "cli1", reused: false, senha: "nao" } },
      { id: pulled[1].id, status: "rejected", reason: "Motivo de teste" },
    ],
  });
  eq("ack atualiza 2", ack.data?.updated, 2);
  const ackAgain = await call({
    action: "command_ack",
    licenseKey: keyA,
    deviceHash,
    results: [{ id: pulled[0].id, status: "applied", result: {} }],
  });
  eq("ack repetido não atualiza", ackAgain.data?.updated, 0);

  eq("push enviado no ack", pushSent.length, 1);
  const decrypted = decryptPush(pushSent[0].body, ua, uaPublic, authSecret);
  check("push payload legível", decrypted.includes("App Assistec System"), decrypted);
  check("push cita recusa", decrypted.includes("recusado"), decrypted);
  check("push VAPID assinado", verifyVapid(pushSent[0].headers.Authorization || ""));

  // Lista: dono vê tudo com payload; funcionário só os dele.
  const listDono = await call({ action: "command_list", session: sessionDono });
  eq("lista dono 5", (listDono.data?.commands as unknown[])?.length, 5);
  const firstListed = (listDono.data?.commands as Row[])[0];
  check("lista traz payload", Boolean((firstListed.payload as Row)?.items || (firstListed.payload as Row)?.name || (firstListed.payload as Row)?.customerName || (firstListed.payload as Row)?.orderCode));
  const listFunc = await call({ action: "command_list", session: sessionFunc });
  eq("lista funcionário só os dele", (listFunc.data?.commands as unknown[])?.length, 2);

  // OS pronta no sync dispara push (transição EM_REPARO -> PRONTA).
  pushSent.length = 0;
  await call({ action: "sync", licenseKey: keyA, deviceHash, snapshot: snapshotFor(shopA.name, "PRONTA") });
  eq("push OS pronta", pushSent.length, 1);
  check(
    "push OS pronta cita código",
    decryptPush(pushSent[0].body, ua, uaPublic, authSecret).includes("OS-001")
  );
  // Sync repetido sem transição não repete o aviso.
  await call({ action: "sync", licenseKey: keyA, deviceHash, snapshot: snapshotFor(shopA.name, "PRONTA") });
  eq("push OS pronta não repete", pushSent.length, 1);

  // Desativar funcionário derruba login e sessão.
  const deactivate = await call({
    action: "account_deactivate",
    licenseKey: keyA,
    deviceHash,
    email: "func@lojaa.test",
  });
  eq("desativar funcionário", deactivate.status, 200);
  eq(
    "sessão do desativado cai",
    (await call({ action: "dashboard", session: sessionFunc })).status,
    401
  );
  eq(
    "login do desativado recusado",
    (await call({ action: "login_email", email: "func@lojaa.test", password: "SenhaFunc123" }, "203.0.113.60")).status,
    401
  );
}

// Decripta aes128gcm (RFC 8291) como o navegador faria.
function decryptPush(
  body: Buffer,
  ua: ReturnType<typeof createECDH>,
  uaPublic: Buffer,
  authSecret: Buffer
): string {
  const salt = body.subarray(0, 16);
  const idLen = body[20];
  const serverPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  const shared = ua.computeSecret(serverPublic);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    uaPublic,
    serverPublic,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16)
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
  );
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]);
  // Último byte é o delimitador de padding (0x02).
  return plain.subarray(0, plain.length - 1).toString("utf8");
}

function verifyVapid(authorization: string): boolean {
  const match = authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  if (!match || match[2] !== vapidPublic) return false;
  const [header, claims, signature] = match[1].split(".");
  const claimsJson = JSON.parse(Buffer.from(claims, "base64url").toString());
  if (claimsJson.aud !== "https://push.exemplo.test") return false;
  const publicKeyObj = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: vapidJwk.x, y: vapidJwk.y },
    format: "jwk",
  });
  return cryptoVerify(
    "sha256",
    Buffer.from(`${header}.${claims}`),
    { key: publicKeyObj, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url")
  );
}

// ---------- Aplicação no PC com banco temporário ----------
async function localTests() {
  const dir = mkdtempSync(join(tmpdir(), "assistec-app-commands-"));
  const dbPath = join(dir, "test.db");
  process.env.DATABASE_URL = `file:${dbPath}`;
  process.env.ASSISTEC_DATA_DIR = dir;
  execSync("npx prisma db push --skip-generate", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: `file:${dbPath}` },
    stdio: "pipe",
  });
  const { prisma } = await import("../src/lib/prisma");
  const { applyAppCommand } = await import("../src/lib/owner-commands");
  await prisma.settings.create({ data: { id: "main" } });
  const admin = await prisma.user.create({
    data: {
      name: "Admin Teste",
      email: "admin@teste.local",
      passwordHash: "x",
      role: "ADMIN",
    },
  });
  const product = await prisma.product.create({
    data: {
      sku: "CAPA1",
      name: "Capa",
      category: "ACESSORIO",
      stock: 3,
      salePrice: 30,
      costPrice: 7,
    },
  });
  const part = await prisma.product.create({
    data: {
      sku: "TELA1",
      name: "Tela",
      category: "PECA",
      stock: 2,
      salePrice: 0,
      costPrice: 100,
    },
  });
  const cmd = (type: string, payload: Row) =>
    applyAppCommand(
      { id: randomUUID(), clientId: randomUUID(), type: type as never, payload, createdAt: null },
      null
    );

  const c1 = await cmd("create_customer", { name: "Maria Fictícia", phone: "(51) 99999-0000" });
  const c2 = await cmd("create_customer", { name: "Maria Ficticia", phone: "51999990000" });
  eq("cliente reusado por telefone", c2.customerId, c1.customerId);
  eq("reuso marcado", c2.reused, true);

  const osResult = await cmd("create_order", {
    customerName: "Maria Fictícia",
    customerPhone: "(51) 99999-0000",
    deviceBrand: "Samsung",
    deviceModel: "Galaxy A54",
    reportedIssue: "Tela quebrada",
    total: 450,
  });
  const os = await prisma.workOrder.findUnique({
    where: { id: String(osResult.osId) },
    include: { items: true, events: true },
  });
  eq("OS aberta pelo app", os?.status, "ABERTA");
  eq("OS origem APP", os?.origin, "APP");
  eq("OS total do serviço", os?.total, 450);
  eq("OS item serviço", os?.items[0]?.description, "Serviço (aberto pelo app)");
  check("OS evento celular", Boolean(os?.events[0]?.message.includes("celular")));

  // Anotação append com prefixo.
  await cmd("add_order_note", { orderId: os!.id, orderCode: os!.number, note: "Cliente ligou" });
  const noted = await prisma.workOrder.findUnique({ where: { id: os!.id } });
  check("nota com prefixo App", Boolean(noted?.internalNotes?.includes("[App ")));
  check("nota preserva abertura", Boolean(noted?.internalNotes?.includes("Aberta pelo App")));

  // Conflito por baseUpdatedAt velho.
  let conflictMessage = "";
  try {
    await cmd("update_order_status", {
      orderId: os!.id,
      orderCode: os!.number,
      status: "EM_REPARO",
      baseUpdatedAt: "2020-01-01T00:00:00.000Z",
    });
  } catch (error) {
    conflictMessage = error instanceof Error ? error.message : "";
  }
  check("conflito recusado com status atual", conflictMessage.includes("Aberta"), conflictMessage);

  // Peça interna + PRONTA sem ator: baixa com autor admin.
  await prisma.workOrderItem.create({
    data: {
      workOrderId: os!.id,
      type: "PECA_INTERNA",
      description: "Tela",
      productId: part.id,
      qty: 1,
      unitPrice: 0,
      cost: 100,
    },
  });
  const fresh = await prisma.workOrder.findUnique({ where: { id: os!.id } });
  const statusResult = await cmd("update_order_status", {
    orderId: os!.id,
    orderCode: os!.number,
    status: "PRONTA",
    baseUpdatedAt: fresh!.updatedAt.toISOString(),
  });
  eq("status aplicado", statusResult.status, "PRONTA");
  const partAfter = await prisma.product.findUnique({ where: { id: part.id } });
  eq("peça interna baixou", partAfter?.stock, 1);
  const movement = await prisma.stockMovement.findFirst({
    where: { productId: part.id },
  });
  eq("baixa assinada pelo admin", movement?.userId, admin.id);
  // Idempotente: pedir PRONTA de novo aplica sem baixar de novo.
  await cmd("update_order_status", {
    orderId: os!.id,
    orderCode: os!.number,
    status: "PRONTA",
    baseUpdatedAt: "2020-01-01T00:00:00.000Z",
  });
  eq(
    "PRONTA repetida não baixa de novo",
    (await prisma.product.findUnique({ where: { id: part.id } }))?.stock,
    1
  );

  // Venda: caixa fechado recusa; aberto vende com baixa; sem estoque recusa.
  let saleMessage = "";
  try {
    await cmd("create_sale", {
      items: [{ productId: product.id, description: "Capa", qty: 1, unitPrice: 30 }],
      discount: 0,
      payments: [{ method: "PIX", amount: 30 }],
    });
  } catch (error) {
    saleMessage = error instanceof Error ? error.message : "";
  }
  check("venda sem caixa recusada", saleMessage.includes("caixa está fechado"), saleMessage);
  await prisma.cashRegister.create({
    data: { openedById: admin.id, openingAmount: 0, status: "ABERTO" },
  });
  const sale = await cmd("create_sale", {
    items: [{ productId: product.id, description: "Capa", qty: 2, unitPrice: 30 }],
    discount: 10,
    payments: [
      { method: "PIX", amount: 30 },
      { method: "DINHEIRO", amount: 20 },
    ],
  });
  eq("venda total", sale.total, 50);
  eq(
    "estoque baixou na venda",
    (await prisma.product.findUnique({ where: { id: product.id } }))?.stock,
    1
  );
  const saleRow = await prisma.sale.findUnique({
    where: { id: String(sale.saleId) },
    include: { payments: true, items: true },
  });
  eq("venda múltipla registrada", saleRow?.paymentMethod, "MULTIPLO");
  eq("venda 2 formas", saleRow?.payments.length, 2);
  eq("venda autor admin", saleRow?.userId, admin.id);
  let stockMessage = "";
  try {
    await cmd("create_sale", {
      items: [{ productId: product.id, description: "Capa", qty: 5, unitPrice: 30 }],
      discount: 0,
      payments: [{ method: "PIX", amount: 150 }],
    });
  } catch (error) {
    stockMessage = error instanceof Error ? error.message : "";
  }
  check("venda sem estoque recusada clara", stockMessage.includes("Estoque insuficiente"), stockMessage);
  eq("venda recusada não gravou", await prisma.sale.count(), 1);

  await prisma.$disconnect();
}

async function main() {
  await edgeTests();
  await localTests();
  console.log(
    failures
      ? `\n${failures} teste(s) do app falharam.`
      : "\nTodos os testes do app (fila/venda/funcionário/push) passaram."
  );
  process.exit(failures ? 1 : 0);
}

void main();
