// Inicializa o banco SQLite na primeira execução.
// Aplica o prisma/init.sql (gerado em build por `prisma migrate diff`)
// somente se as tabelas ainda não existirem. Idempotente.
const fs = require("fs");
const path = require("path");

async function main() {
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

  const tables = await prisma.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'User'"
  );
  if (Array.isArray(tables) && tables.length > 0) {
    console.log("Banco já inicializado — nada a fazer.");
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
