// Inicializa o banco SQLite na primeira execução.
// Aplica o prisma/init.sql (gerado em build por `prisma migrate diff`)
// somente se as tabelas ainda não existirem. Idempotente.
const fs = require("fs");
const path = require("path");

// Migrações incrementais para bancos criados por versões anteriores.
// Cada passo confere antes de aplicar (idempotente) e nunca apaga dados.
async function migrate(prisma) {
  const cols = await prisma.$queryRawUnsafe("PRAGMA table_info(WorkOrder)");
  const names = new Set((cols || []).map((c) => c.name));
  if (!names.has("notifiedAt")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE WorkOrder ADD COLUMN notifiedAt DATETIME"
    );
    console.log("Migração: WorkOrder.notifiedAt adicionada.");
  }
  // Avisos por email: resultado do envio automático por OS.
  for (const [col, type] of [
    ["emailNotifiedAt", "DATETIME"],
    ["emailNotifyStatus", "TEXT"],
    ["emailNotifyError", "TEXT"],
  ]) {
    if (!names.has(col)) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE WorkOrder ADD COLUMN ${col} ${type}`
      );
      console.log(`Migração: WorkOrder.${col} adicionada.`);
    }
  }
  // Pacote Estoque: código do fornecedor no produto + registro de importações
  // (a chave da NF-e única impede importar a mesma nota duas vezes).
  const pcols = await prisma.$queryRawUnsafe("PRAGMA table_info(Product)");
  const pnames = new Set((pcols || []).map((c) => c.name));
  if (!pnames.has("supplierCode")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE Product ADD COLUMN supplierCode TEXT"
    );
    console.log("Migração: Product.supplierCode adicionada.");
  }
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS "StockImport" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "kind" TEXT NOT NULL,
      "nfeKey" TEXT,
      "supplierName" TEXT,
      "supplierDoc" TEXT,
      "invoiceNumber" TEXT,
      "itemCount" INTEGER NOT NULL DEFAULT 0,
      "totalValue" REAL NOT NULL DEFAULT 0,
      "userId" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`
  );
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS "StockImport_nfeKey_key" ON "StockImport"("nfeKey")'
  );
  // Senha temporária definida pelo admin: força troca no próximo login.
  const ucols = await prisma.$queryRawUnsafe("PRAGMA table_info(User)");
  const unames = new Set((ucols || []).map((c) => c.name));
  if (!unames.has("mustChangePassword")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE User ADD COLUMN mustChangePassword BOOLEAN NOT NULL DEFAULT false"
    );
    console.log("Migração: User.mustChangePassword adicionada.");
  }
  // Revogação de sessão: versão sobe ao inativar/rebaixar/trocar senha.
  // Coluna nova com padrão 0 — banco existente e JWT antigo (sem o campo,
  // tratado como 0) continuam valendo até a primeira revogação.
  if (!unames.has("sessionVersion")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE User ADD COLUMN sessionVersion INTEGER NOT NULL DEFAULT 0"
    );
    console.log("Migração: User.sessionVersion adicionada.");
  }
  // Horário de funcionamento da loja (JSON em Settings).
  const scols = await prisma.$queryRawUnsafe("PRAGMA table_info(Settings)");
  const snames = new Set((scols || []).map((c) => c.name));
  if (!snames.has("shopLogo")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE Settings ADD COLUMN shopLogo TEXT NOT NULL DEFAULT ''"
    );
    console.log("Migração: Settings.shopLogo adicionada.");
  }
  if (!snames.has("businessHours")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE Settings ADD COLUMN businessHours TEXT NOT NULL DEFAULT ''"
    );
    console.log("Migração: Settings.businessHours adicionada.");
  }
}

async function main() {
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

  const tables = await prisma.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'User'"
  );
  if (Array.isArray(tables) && tables.length > 0) {
    await migrate(prisma);
    console.log("Banco já inicializado — migrações conferidas.");
    await prisma.$disconnect();
    return;
  }

  const raw = fs.readFileSync(path.join(__dirname, "init.sql"), "utf8");
  const statements = raw
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await prisma.$executeRawUnsafe(stmt);
  }
  console.log(`Banco inicializado (${statements.length} comandos).`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
