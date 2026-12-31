// Testes do Painel do administrador Fase 1 (27/12/2026), sem rede e sem
// tocar na nuvem real: a Edge Function roda aqui com Supabase e servidor
// de licenças falsos em memória, e chaves de licença fictícias assinadas
// com uma chave de teste (a pública real é trocada só nesta cópia).
//
// Cobre: relatórios (somas com dados fictícios), espelho sem
// senha/hash/foto/senha de aparelho/CPF/IMEI/defeito/custo, isolamento
// entre lojas por email e por chave, Essencial recusado, login errado
// genérico, rate limit, sessão expirada/revogada/logout, recuperação
// pela chave e trilha de auditoria sem segredo.
//
// Rodar: npm run test:owner-panel
import { generateKeyPairSync, sign as cryptoSign, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { buildOwnerReports } from "../src/lib/owner-reports";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}
function eq(name: string, actual: unknown, expected: unknown) {
  check(name, actual === expected, `esperado ${String(expected)}, veio ${String(actual)}`);
}

// ---------- Parte 1: relatórios puros, somas conferidas à mão ----------
const now = new Date("2026-12-27T12:00:00");
const day = (d: string) => new Date(`${d}T10:00:00`);
const reports = buildOwnerReports({
  now,
  sales: [
    { total: 100, paymentMethod: "PIX", createdAt: day("2026-12-27"), sellerName: "Ana", commissionPercent: 10 },
    { total: 50, paymentMethod: "DINHEIRO", createdAt: day("2026-12-26"), sellerName: "Ana", commissionPercent: 10 },
    { total: 200, paymentMethod: "CREDITO", createdAt: day("2026-12-01"), sellerName: "Bruno", commissionPercent: 5 },
  ],
  receipts: [{ amount: 80, method: "PIX", paidAt: day("2026-12-27") }],
  orders: [
    { status: "PRONTA", total: 300, balance: 120, createdAt: day("2026-12-20"), deliveredAt: null, startedAt: day("2026-12-21"), finishedAt: new Date("2026-12-21T22:00:00"), forecastAt: day("2026-12-26") },
    { status: "EM_REPARO", total: 150, balance: 150, createdAt: day("2026-12-25"), deliveredAt: null, startedAt: null, finishedAt: null, forecastAt: day("2026-12-26") },
    { status: "ENTREGUE", total: 90, balance: 0, createdAt: day("2026-12-10"), deliveredAt: day("2026-12-12"), startedAt: day("2026-12-11"), finishedAt: new Date("2026-12-11T16:00:00"), forecastAt: null },
  ],
  products: [
    { name: "Capa", stock: 10, minStock: 2, salePrice: 30 },
    { name: "Tela", stock: 0, minStock: 1, salePrice: 400 },
    { name: "Cabo", stock: 1, minStock: 5, salePrice: 25 },
  ],
  soldItems: [
    { description: "Capa", qty: 3, unitPrice: 30 },
    { description: "Cabo", qty: 2, unitPrice: 25 },
    { description: "Capa", qty: 1, unitPrice: 30 },
  ],
  payables: [
    { description: "Aluguel", amount: 1000, dueDate: day("2026-12-20"), supplierName: "Imobiliária" },
    { description: "Peças", amount: 500, dueDate: day("2027-01-05"), supplierName: "Fornecedor X" },
    { description: "Internet", amount: 100, dueDate: day("2027-03-01"), supplierName: "" },
  ],
  openSalesTotal: 70,
  salesTruncated: false,
  receiptsTruncated: false,
});
eq("relatório: vendas somam 350", reports.sales.reduce((s, v) => s + v.total, 0), 350);
eq("relatório: recebimentos OS somam 80", reports.receipts[0].total, 80);
eq("relatório: OS abertas", reports.os.openCount, 2);
eq("relatório: OS prontas", reports.os.readyCount, 1);
eq("relatório: OS atrasadas (pronta não conta)", reports.os.lateCount, 1);
eq("relatório: tempo médio (12h+6h)/2", reports.os.avgRepairHours, 9);
eq("relatório: valor estoque varejo 300+25", reports.stock.retailValue, 325);
eq("relatório: estoque baixo", reports.stock.lowCount, 2);
eq("relatório: sem estoque", reports.stock.outCount, 1);
eq("relatório: giro 6 itens", reports.stock.soldQtyInPeriod, 6);
eq("relatório: mais vendido Capa x4", `${reports.stock.topSold[0].name}:${reports.stock.topSold[0].qty}`, "Capa:4");
eq("relatório: a receber OS 270", reports.finance.receivableOrders, 270);
eq("relatório: a receber total 340", reports.finance.receivableTotal, 340);
eq("relatório: a pagar aberto 1600", reports.finance.payableOpen, 1600);
eq("relatório: a pagar vencido 1000", reports.finance.payableOverdue, 1000);
eq("relatório: vence em 30d 500", reports.finance.payableNext30, 500);
const reportsJson = JSON.stringify(reports);
for (const proibido of ["passwordHash", "unlockCode", "costPrice", "document", "imei", "photo"]) {
  check(`relatório sem ${proibido}`, !reportsJson.includes(proibido));
}

// ---------- Parte 2: Edge Function com nuvem falsa ----------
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
  const payload = Buffer.from(JSON.stringify({ v: 2, id, n: name, p: plan, i: "2026-12-01", e: null }));
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length);
  const signature = cryptoSign(null, payload, privateKey);
  const body = base32Encode(Buffer.concat([len, payload, signature]));
  return "AST1-" + (body.match(/.{1,5}/g) || []).join("-");
}

const shopA = { id: randomUUID(), name: "Loja A Fictícia" };
const shopB = { id: randomUUID(), name: "Loja B Fictícia" };
const shopC = { id: randomUUID(), name: "Loja C Essencial" };
const keyA = makeKey(shopA.id, shopA.name, "completo");
const keyB = makeKey(shopB.id, shopB.name, "completo");
const keyC = makeKey(shopC.id, shopC.name, "essencial");
const licenseRegistry = new Map([
  [keyA, { licenseId: shopA.id, status: "active" }],
  [keyB, { licenseId: shopB.id, status: "active" }],
  [keyC, { licenseId: shopC.id, status: "active" }],
]);

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  owner_shops: [],
  owner_accounts: [],
  owner_sessions: [],
  owner_audit_log: [],
  owner_commands: [],
  owner_push_subscriptions: [],
};
const rateCounters = new Map<string, number>();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const body = init.body ? JSON.parse(String(init.body)) : {};
  // Servidor de licenças falso.
  if (url.includes("jsaefyblivvfbevnsasr")) {
    if (body.action === "panel_status") {
      const found = [...licenseRegistry.values()].find((v) => v.licenseId === body.license_id);
      return jsonResponse(found && found.status === "active" ? { ok: true } : { ok: false, reason: "revoked" });
    }
    const found = licenseRegistry.get(body.key);
    if (!found || found.status !== "active") return jsonResponse({ ok: false, reason: "not_found" });
    if (body.action === "panel_validate") return jsonResponse({ ok: true, license_id: found.licenseId });
    return jsonResponse({ ok: true }); // validate (sync/app)
  }
  // PostgREST falso.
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
      op === "eq" ? String(row[k]) === v : op === "is" && v === "null" ? row[k] == null : false
    );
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
      row = { id: randomUUID(), created_at: new Date().toISOString(), revoked_at: null, ...body };
      rows.push(row);
    }
    const prefer = String((init.headers as Record<string, string>)?.Prefer || "");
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
    const prefer = String((init.headers as Record<string, string>)?.Prefer || "");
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
        })[name] || null,
    },
  },
});
vm.runInContext(code + "\n;globalThis.__handle = handleRequest;", context);
const handle = (context as unknown as { __handle: (req: Request) => Promise<Response> }).__handle;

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
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: res.status, data };
}

const deviceHash = "a".repeat(64);
function snapshotFor(name: string, salesTotal: number) {
  return {
    shop: { name, phone: "(51) 90000-0000" },
    orders: [
      {
        id: "os1", code: "OS-001", status: "PRONTA", customerName: "Cliente Fictício",
        deviceLabel: "Samsung Galaxy", total: 300, balance: 120,
        forecastAt: null, createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-27T10:00:00.000Z",
        // Campos proibidos plantados: a whitelist tem que barrar todos.
        passwordHash: "HASH-SECRETO", unlockCode: "9876", photo: "data:image/png;base64,AAAA",
        document: "123.456.789-00", imei: "123456789012345", reportedIssue: "defeito secreto",
      },
    ],
    cash: {
      open: true, openedAt: "2026-12-27T08:00:00.000Z", todaySales: salesTotal,
      todayReceived: salesTotal, todayByMethod: { PIX: salesTotal },
      last7Sales: salesTotal, last30Sales: salesTotal, recentSales: [], recentMovements: [],
    },
    stock: {
      totalProducts: 1, lowCount: 0,
      items: [{ id: "p1", name: "Capa", sku: "CAPA1", stock: 10, minStock: 2, price: 30, costPrice: 7 }],
    },
    reports: {
      periodDays: 90,
      sales: [{ date: "2026-12-27", total: salesTotal, method: "PIX", seller: "Ana", commissionPercent: 10, cost: 1 }],
      receipts: [{ date: "2026-12-27", total: 80, method: "PIX" }],
      salesTruncated: false, receiptsTruncated: false,
      os: {
        byStatus: [{ status: "PRONTA", count: 1, total: 300, balance: 120 }],
        openCount: 1, readyCount: 1, lateCount: 0, openedInPeriod: 1, deliveredInPeriod: 0,
        avgRepairHours: 9, avgRepairCount: 2,
        daily: [{ date: "2026-12-27", opened: 1, delivered: 0 }],
      },
      stock: { retailValue: 300, units: 10, totalProducts: 1, lowCount: 0, outCount: 0, soldQtyInPeriod: 4, topSold: [{ name: "Capa", qty: 4, total: 120 }] },
      finance: {
        receivableOrders: 120, receivableOpenSales: 0, receivableTotal: 120,
        payableOpen: 1000, payableOverdue: 1000, payableNext30: 0,
        upcomingPayables: [{ description: "Aluguel", supplier: "", amount: 1000, dueDate: "2026-12-20T10:00:00.000Z", overdue: true }],
      },
      segredoExtra: "NAO-PODE-SUBIR",
    },
    syncedAt: new Date().toISOString(),
  };
}

async function main() {
  // Sync das duas lojas + Essencial recusado.
  eq("sync loja A", (await call({ action: "sync", licenseKey: keyA, deviceHash, snapshot: snapshotFor(shopA.name, 350) })).status, 200);
  eq("sync loja B", (await call({ action: "sync", licenseKey: keyB, deviceHash, snapshot: snapshotFor(shopB.name, 999) })).status, 200);
  const syncC = await call({ action: "sync", licenseKey: keyC, deviceHash, snapshot: snapshotFor(shopC.name, 1) });
  check("sync Essencial recusado", syncC.status === 403 && syncC.data?.reason === "plan_essencial");

  // Cadastro da conta do dono a partir do app.
  const weak = await call({ action: "account_register", licenseKey: keyA, deviceHash, email: "dono@lojaa.test", password: "curta1" });
  check("senha fraca recusada", weak.status === 400 && weak.data?.reason === "weak_password");
  eq("cadastro A", (await call({ action: "account_register", licenseKey: keyA, deviceHash, email: "Dono@LojaA.test", password: "SenhaForte123" })).status, 200);
  eq("cadastro B", (await call({ action: "account_register", licenseKey: keyB, deviceHash, email: "dono@lojab.test", password: "OutraSenha456" })).status, 200);
  const regC = await call({ action: "account_register", licenseKey: keyC, deviceHash, email: "dono@lojac.test", password: "SenhaForte123" });
  check("cadastro Essencial recusado", regC.status === 403 && regC.data?.reason === "plan_essencial");
  const statusA = await call({ action: "account_status", licenseKey: keyA, deviceHash });
  check("account_status A", statusA.data?.registered === true && statusA.data?.email === "dono@lojaa.test");
  check("hash guardado é PBKDF2", String(tables.owner_accounts[0].password_hash).startsWith("pbkdf2-sha256$600000$"));
  check("senha crua não está no banco", !JSON.stringify(tables).includes("SenhaForte123"));

  // Login por email + isolamento + whitelist.
  const loginA = await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaForte123" });
  check("login email A", loginA.status === 200 && typeof loginA.data?.session === "string");
  const sessionA = String(loginA.data?.session);
  const dashA = await call({ action: "dashboard", session: sessionA });
  eq("dashboard A é da loja A", (dashA.data?.shop as Row)?.name, shopA.name);
  const dashAJson = JSON.stringify(dashA.data);
  check("dashboard A não vê loja B", !dashAJson.includes(shopB.name) && !dashAJson.includes("999"));
  for (const proibido of ["HASH-SECRETO", "9876", "123.456.789-00", "123456789012345", "defeito secreto", "costPrice", "NAO-PODE-SUBIR", "passwordHash", "unlockCode"]) {
    check(`espelho sem ${proibido}`, !dashAJson.includes(proibido));
  }
  const repA = dashA.data?.reports as Row;
  eq("relatório no dashboard: venda 350", (repA.sales as Row[])[0].total, 350);
  eq("relatório no dashboard: a receber 120", (repA.finance as Row).receivableTotal, 120);

  // Login por chave da loja B não enxerga A.
  const loginB = await call({ action: "login", licenseKey: keyB });
  check("login chave B", loginB.status === 200);
  const dashB = await call({ action: "dashboard", session: loginB.data?.session });
  eq("dashboard B é da loja B", (dashB.data?.shop as Row)?.name, shopB.name);
  check("dashboard B não vê loja A", !JSON.stringify(dashB.data).includes(shopA.name));

  // Erro genérico: senha errada = email inexistente.
  const wrong = await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaErrada999" }, "203.0.113.20");
  const unknown = await call({ action: "login_email", email: "ninguem@lojaa.test", password: "SenhaErrada999" }, "203.0.113.21");
  check("login errado genérico", wrong.status === 401 && wrong.data?.reason === "invalid_credentials");
  check("email inexistente igual", unknown.status === wrong.status && unknown.data?.reason === wrong.data?.reason && unknown.data?.message === wrong.data?.message);

  // Rate limit por email+IP (10/15min).
  let lastStatus = 0;
  for (let i = 0; i < 11; i++) {
    lastStatus = (await call({ action: "login_email", email: "alvo@lojaa.test", password: "Tentativa123" }, "203.0.113.30")).status;
  }
  eq("rate limit devolve 429", lastStatus, 429);

  // Logout revoga; sessão adulterada/expirada recusada.
  await call({ action: "logout", session: sessionA });
  eq("sessão após logout recusada", (await call({ action: "dashboard", session: sessionA })).status, 401);
  eq("sessão adulterada recusada", (await call({ action: "dashboard", session: "ps1.tokenfalso" })).status, 401);
  const loginA2 = await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaForte123" });
  const sessionA2 = String(loginA2.data?.session);
  const rowA2 = tables.owner_sessions[tables.owner_sessions.length - 1];
  rowA2.expires_at = new Date(Date.now() - 1000).toISOString();
  eq("sessão expirada recusada", (await call({ action: "dashboard", session: sessionA2 })).status, 401);

  // Revogar todas pelo app derruba a sessão aberta.
  const loginA3 = await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaForte123" });
  eq("revogar sessões pelo app", (await call({ action: "account_revoke_sessions", licenseKey: keyA, deviceHash })).status, 200);
  eq("sessão revogada recusada", (await call({ action: "dashboard", session: loginA3.data?.session })).status, 401);

  // Recuperação pela chave: senha velha morre, nova entra, sessão cai.
  const loginA4 = await call({ action: "login", licenseKey: keyA });
  const reset = await call({ action: "account_reset_with_key", licenseKey: keyA, email: "dono@lojaa.test", password: "SenhaNova789" });
  eq("recuperação pela chave", reset.status, 200);
  eq("sessão anterior cai na recuperação", (await call({ action: "dashboard", session: loginA4.data?.session })).status, 401);
  eq("senha velha não entra", (await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaForte123" }, "203.0.113.40")).status, 401);
  eq("senha nova entra", (await call({ action: "login_email", email: "dono@lojaa.test", password: "SenhaNova789" }, "203.0.113.41")).status, 200);

  // Licença revogada derruba login e dashboard.
  const loginB2 = await call({ action: "login_email", email: "dono@lojab.test", password: "OutraSenha456" });
  licenseRegistry.get(keyB)!.status = "revoked";
  eq("dashboard com licença revogada recusado", (await call({ action: "dashboard", session: loginB2.data?.session })).status, 401);
  eq("login com licença revogada recusado", (await call({ action: "login_email", email: "dono@lojab.test", password: "OutraSenha456" }, "203.0.113.50")).status, 403);
  licenseRegistry.get(keyB)!.status = "active";

  // Auditoria: eventos presentes, sem email cru/senha/chave.
  const events = tables.owner_audit_log.map((r) => r.event);
  for (const event of ["account_created", "login_ok", "login_fail", "login_rate_limited", "logout", "sessions_revoked", "password_reset_key"]) {
    check(`auditoria tem ${event}`, events.includes(event));
  }
  const auditJson = JSON.stringify(tables.owner_audit_log);
  check("auditoria sem email cru", !auditJson.includes("dono@lojaa.test"));
  check("auditoria sem senha/chave", !auditJson.includes("Senha") && !auditJson.includes("AST1"));

  console.log(failures ? `\n${failures} teste(s) do painel falharam.` : "\nTodos os testes do painel passaram.");
  process.exit(failures ? 1 : 0);
}

void main();
