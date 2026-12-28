// Teste da migração v6 -> v7 sobre banco COM dados (fictícios):
// monta um banco no formato v6 (init.sql atual menos as colunas/
// tabelas da v7), grava linhas, roda desktop/init-db.cjs e confere
// preservação, backfill, cópia pré-migração e user_version=7.
// Rodar: node scripts/test-migration-v7.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "assistec-v7-"));
const dbPath = join(dir, "assistec.db");
const url = `file:${dbPath}`;
const prisma = new PrismaClient({ datasourceUrl: url });
const run = (sql) => prisma.$executeRawUnsafe(sql);

const raw = readFileSync(join(root, "prisma/init.sql"), "utf8");
const statements = raw
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .split(/;\s*\n/)
  .map((s) => s.trim())
  .filter(Boolean);
for (const stmt of statements) await run(stmt);

// Volta ao formato v6: remove o que a v7 adiciona.
await run('DROP TABLE "SalePayment"');
await run('DROP INDEX IF EXISTS "Product_imei1_key"');
await run('DROP INDEX IF EXISTS "Product_imei2_key"');
await run('DROP INDEX IF EXISTS "Product_imei1_idx"');
await run('DROP INDEX IF EXISTS "Product_imei2_idx"');
await run('DROP INDEX IF EXISTS "Payable_kind_status_dueDate_idx"');
await run('DROP INDEX IF EXISTS "Payable_groupId_idx"');
await run('DROP INDEX IF EXISTS "Payable_category_idx"');
for (const [table, col] of [
  ["User", "hideValues"],
  ["Product", "imei1"], ["Product", "imei2"], ["Product", "batteryHealth"],
  ["Product", "deviceCondition"], ["Product", "deviceOrigin"],
  ["Product", "wholesalePrice"],
  ["SaleItem", "imei"],
]) {
  await run(`ALTER TABLE "${table}" DROP COLUMN "${col}"`);
}
// Payable volta à definição v6 (a FK de customerId impede DROP COLUMN).
await run('DROP TABLE "Payable"');
await run(`CREATE TABLE "Payable" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "supplierId" TEXT,
  "description" TEXT NOT NULL,
  "amount" REAL NOT NULL,
  "dueDate" DATETIME NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ABERTO',
  "paidAt" DATETIME,
  "notes" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Payable_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE SET NULL ON UPDATE CASCADE
)`);
await run('CREATE INDEX "Payable_status_dueDate_idx" ON "Payable"("status", "dueDate")');

// Dados fictícios no formato antigo.
await run(`INSERT INTO "User" (id,name,email,passwordHash,role,updatedAt) VALUES ('u1','Admin Teste','admin@teste.local','x','ADMIN',CURRENT_TIMESTAMP)`);
await run(`INSERT INTO "Customer" (id,name,document,updatedAt) VALUES ('c1','Cliente Teste','000',CURRENT_TIMESTAMP)`);
await run(`INSERT INTO "Device" (id,customerId,type,brand,model,updatedAt) VALUES ('d1','c1','CELULAR','Marca','Modelo',CURRENT_TIMESTAMP)`);
await run(`INSERT INTO "WorkOrder" (id,number,customerId,deviceId,reportedIssue,total,updatedAt) VALUES ('os1','OS-001','c1','d1','tela',500,CURRENT_TIMESTAMP)`);
await run(`INSERT INTO "Product" (id,sku,name,category,costPrice,salePrice,stock,updatedAt) VALUES ('p1','SKU1','Tela teste','PECA',180,0,3,CURRENT_TIMESTAMP)`);
await run(`INSERT INTO "Payable" (id,description,amount,dueDate,status,paidAt) VALUES ('pay1','Aluguel antigo',1000,'2026-12-10','PAGO','2026-12-10')`);
await run(`INSERT INTO "Payable" (id,description,amount,dueDate,status) VALUES ('pay2','Fornecedor antigo',300,'2027-01-05','ABERTO')`);
await run(`INSERT INTO "CashRegister" (id,openedById) VALUES ('r1','u1')`);
await run(`INSERT INTO "Sale" (id,number,registerId,userId,paymentMethod,total) VALUES ('s1','VD-1','r1','u1','DINHEIRO',100)`);
await run(`INSERT INTO "SaleItem" (id,saleId,sku,description,qty,unitPrice,cost) VALUES ('si1','s1','SKU1','Tela teste',1,100,60)`);
await run("PRAGMA user_version = 6");
await prisma.$disconnect();

execFileSync("node", [join(root, "desktop/init-db.cjs")], {
  env: { ...process.env, DATABASE_URL: url },
  stdio: "inherit",
});

const check = new PrismaClient({ datasourceUrl: url });
const one = async (sql) => (await check.$queryRawUnsafe(sql))[0];
let failures = 0;
const assert = (name, cond) => {
  console.log(`${cond ? "ok  " : "FALHA"} ${name}`);
  if (!cond) failures++;
};
assert("user_version virou 7", Number((await one("PRAGMA user_version")).user_version) === 7);
assert("OS preservada", Number((await one("SELECT COUNT(*) AS n FROM WorkOrder")).n) === 1);
assert("produto preservado", Number((await one("SELECT COUNT(*) AS n FROM Product")).n) === 1);
assert("venda antiga preservada", Number((await one("SELECT COUNT(*) AS n FROM Sale")).n) === 1);
const pay1 = await one("SELECT kind, paidAmount FROM Payable WHERE id='pay1'");
assert("conta paga antiga: kind PAGAR + paidAmount cheio", pay1.kind === "PAGAR" && Number(pay1.paidAmount) === 1000);
const pay2 = await one("SELECT paidAmount FROM Payable WHERE id='pay2'");
assert("conta aberta antiga: paidAmount 0", Number(pay2.paidAmount) === 0);
const user = await one("SELECT hideValues FROM User WHERE id='u1'");
assert("hideValues nasce desligado", Number(user.hideValues) === 0);
assert("tabela SalePayment criada", Boolean(await one("SELECT name FROM sqlite_master WHERE type='table' AND name='SalePayment'")));
assert("índice único de IMEI criado", Boolean(await one("SELECT name FROM sqlite_master WHERE type='index' AND name='Product_imei1_key'")));
const backups = existsSync(join(dir, "backups")) ? readdirSync(join(dir, "backups")) : [];
assert("cópia pré-migração criada", backups.some((f) => f.startsWith("assistec-pre-migracao-")));
// Idempotência: rodar de novo não quebra nem duplica.
execFileSync("node", [join(root, "desktop/init-db.cjs")], {
  env: { ...process.env, DATABASE_URL: url },
  stdio: "pipe",
});
assert("segunda execução idempotente", Number((await one("SELECT COUNT(*) AS n FROM Payable")).n) === 2);
await check.$disconnect();
if (failures) {
  console.error(`\n${failures} falha(s) na migração v7.`);
  process.exit(1);
}
console.log("\nMigração v6 -> v7 ok (banco de teste em " + dir + ").");
