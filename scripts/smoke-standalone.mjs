// Smoke test automatizado do programa empacotado (standalone).
// Sobe o servidor de .next/standalone com banco fictício temporário,
// cria admin/cliente/produto/OS de teste, abre as telas centrais com
// sessão válida, exporta o Excel do estoque, reinicia e confere que os
// dados continuam lá. Rode depois de `npm run desktop:build`:
//   npm run smoke
// Não toca em banco real nem em serviço de internet.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");
if (!existsSync(join(standalone, "server.js"))) {
  console.error("standalone não encontrado — rode `npm run desktop:build` antes.");
  process.exit(1);
}
const require = createRequire(join(standalone, "server.js"));
const { PrismaClient } = require("@prisma/client");
const { SignJWT } = require("jose");
const bcrypt = require("bcryptjs");

const dir = mkdtempSync(join(tmpdir(), "assistec-smoke-"));
const dbPath = join(dir, "assistec.db");
const env = {
  ...process.env,
  NODE_ENV: "production",
  DATABASE_URL: `file:${dbPath}`,
  AUTH_SECRET: "smoke-test-secret-nao-usar-em-producao",
  ASSISTEC_DATA_DIR: dir,
  HOSTNAME: "127.0.0.1",
};
let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitServer(port, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login`);
      if (res.status < 500) return true;
    } catch {}
    await sleep(500);
  }
  return false;
}

function startServer(port) {
  const child = spawn(process.execPath, [join(standalone, "server.js")], {
    cwd: standalone,
    env: { ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (d) => process.stderr.write(`[servidor] ${d}`));
  return child;
}

async function main() {
  // Banco fictício pelo mesmo caminho do programa instalado.
  execFileSync(process.execPath, [join(standalone, "init-db.cjs")], { env, stdio: "inherit" });
  execFileSync(process.execPath, [join(standalone, "seed.cjs")], { env, stdio: "inherit" });

  const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  const version = await prisma.$queryRawUnsafe("PRAGMA user_version");
  check("user_version do esquema", Number(version[0]?.user_version) >= 2, String(version[0]?.user_version));
  const indexes = await prisma.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type='index'"
  );
  check("índices criados", indexes.length >= 20, `${indexes.length} índices`);

  const admin = await prisma.user.create({
    data: {
      name: "Admin Smoke",
      email: "smoke@exemplo.local",
      passwordHash: await bcrypt.hash("1234", 10),
      role: "ADMIN",
    },
  });
  const customer = await prisma.customer.create({
    data: { name: "Cliente Smoke", document: "000.000.000-00" },
  });
  const device = await prisma.device.create({
    data: { customerId: customer.id, type: "CELULAR", brand: "Marca", model: "Modelo Smoke" },
  });
  await prisma.product.create({
    data: { sku: "SMOKE-1", name: "Produto Smoke", category: "Peças", salePrice: 100, stock: 5 },
  });
  await prisma.workOrder.create({
    data: {
      number: "OS-001",
      customerId: customer.id,
      deviceId: device.id,
      reportedIssue: "Tela quebrada (teste)",
      total: 250,
    },
  });
  await prisma.$disconnect();

  const token = await new SignJWT({
    id: admin.id,
    name: admin.name,
    email: admin.email,
    role: "ADMIN",
    sessionVersion: 0,
    sv: 0,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(env.AUTH_SECRET));
  const headers = { cookie: `ast_session=${token}` };

  for (let round = 1; round <= 2; round++) {
    const port = 3400 + round;
    const server = startServer(port);
    try {
      check(`servidor sobe (rodada ${round})`, await waitServer(port));
      for (const [path, marker] of [
        ["/", ""],
        ["/os", "OS-001"],
        ["/caixa", ""],
        ["/estoque", "Produto Smoke"],
        ["/financeiro", ""],
        ["/clientes", "Cliente Smoke"],
        ["/area-fiscal", "Área Fiscal"],
        ["/area-fiscal?aba=pendencias", "Pendências"],
        ["/estoque?novo=1", "Novo produto"],
        ["/os/nova?simples=1", "Cliente"],
        ["/configuracoes", "Área Fiscal"],
        ["/configuracoes?secao=tema", "Tema"],
        ["/configuracoes?secao=painel", "Painel do administrador"],
      ]) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers });
        const text = await res.text();
        check(
          `GET ${path} (rodada ${round})`,
          res.status === 200 && (!marker || text.includes(marker)),
          `status ${res.status}`
        );
      }
      if (round === 1) {
        const xlsx = await fetch(
          `http://127.0.0.1:${port}/api/estoque/exportar?formato=xlsx`,
          { headers }
        );
        const buf = Buffer.from(await xlsx.arrayBuffer());
        check(
          "exportar Excel do estoque",
          xlsx.status === 200 && buf.subarray(0, 2).toString() === "PK",
          `status ${xlsx.status}, ${buf.length} bytes`
        );
      }
    } finally {
      server.kill("SIGTERM");
      await sleep(800);
      if (!server.killed) server.kill("SIGKILL");
    }
  }

  rmSync(dir, { recursive: true, force: true });
  if (failures) {
    console.error(`\nSmoke test: ${failures} falha(s).`);
    process.exit(1);
  }
  console.log("\nSmoke test passou (inclui reiniciar preservando dados).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
