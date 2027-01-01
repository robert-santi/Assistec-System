// Inicializa o banco SQLite na primeira execução.
// Aplica o prisma/init.sql (gerado em build por `prisma migrate diff`)
// somente se as tabelas ainda não existirem. Idempotente.
const fs = require("fs");
const path = require("path");

// Versão do esquema gravada em PRAGMA user_version. Banco de versão maior
// que esta (backup de programa mais novo) não é migrado nem restaurado:
// abrir com código velho poderia corromper dado novo.
const SCHEMA_VERSION = 8;

const INDEXES = [
  ["Customer_name_idx", "Customer", "name"],
  ["Customer_document_idx", "Customer", "document"],
  ["Customer_phone_idx", "Customer", "phone"],
  ["Device_customerId_idx", "Device", "customerId"],
  ["Device_imei_idx", "Device", "imei"],
  ["Device_serialNumber_idx", "Device", "serialNumber"],
  ["WorkOrder_status_createdAt_idx", "WorkOrder", "status, createdAt"],
  ["WorkOrder_customerId_createdAt_idx", "WorkOrder", "customerId, createdAt"],
  ["WorkOrder_technicianId_status_idx", "WorkOrder", "technicianId, status"],
  ["WorkOrder_paymentStatus_status_idx", "WorkOrder", "paymentStatus, status"],
  ["WorkOrderEvent_workOrderId_createdAt_idx", "WorkOrderEvent", "workOrderId, createdAt"],
  ["Product_name_idx", "Product", "name"],
  ["Product_barcode_idx", "Product", "barcode"],
  ["Product_active_category_idx", "Product", "active, category"],
  ["StockMovement_productId_createdAt_idx", "StockMovement", "productId, createdAt"],
  ["Quote_status_createdAt_idx", "Quote", "status, createdAt"],
  ["Quote_customerId_createdAt_idx", "Quote", "customerId, createdAt"],
  ["Invoice_status_createdAt_idx", "Invoice", "status, createdAt"],
  ["Invoice_customerId_createdAt_idx", "Invoice", "customerId, createdAt"],
  ["Payment_paidAt_idx", "Payment", "paidAt"],
  ["Payment_workOrderId_idx", "Payment", "workOrderId"],
  ["Payment_customerId_paidAt_idx", "Payment", "customerId, paidAt"],
  ["Payable_status_dueDate_idx", "Payable", "status, dueDate"],
  ["CashRegister_status_openedAt_idx", "CashRegister", "status, openedAt"],
  ["Sale_status_createdAt_idx", "Sale", "status, createdAt"],
  ["Sale_registerId_status_idx", "Sale", "registerId, status"],
  ["Sale_userId_createdAt_idx", "Sale", "userId, createdAt"],
];

function dbFilePath() {
  const url = process.env.DATABASE_URL || "";
  const m = url.match(/^file:(.+)$/);
  return m ? m[1].split("?")[0] : null;
}

async function schemaVersion(prisma) {
  const rows = await prisma.$queryRawUnsafe("PRAGMA user_version");
  return Number(rows && rows[0] ? rows[0].user_version : 0) || 0;
}

// Cópia consistente antes de migrar banco existente. Falha aqui aborta a
// migração: melhor não abrir do que migrar sem rede de segurança.
async function backupBeforeMigration(prisma) {
  const dbPath = dbFilePath();
  if (!dbPath || !fs.existsSync(dbPath)) return;
  const dir = path.join(path.dirname(dbPath), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const target = path.join(dir, `assistec-pre-migracao-${stamp}.db`);
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log("Cópia pré-migração criada em", target);
}

// Migrações incrementais para bancos criados por versões anteriores.
// Cada passo confere antes de aplicar (idempotente) e nunca apaga dados.
async function migrate(prisma) {
  const integrity = await prisma.$queryRawUnsafe("PRAGMA integrity_check");
  const integrityResult =
    integrity && integrity[0] ? Object.values(integrity[0])[0] : "";
  if (integrityResult !== "ok") {
    throw new Error(
      `Banco de dados com problema de integridade (${integrityResult}). ` +
        "Restaure um backup em Configurações ou fale com o suporte."
    );
  }
  const version = await schemaVersion(prisma);
  if (version > SCHEMA_VERSION) {
    throw new Error(
      "Este banco é de uma versão mais nova do Assistec System. " +
        "Atualize o programa antes de abrir."
    );
  }
  if (version < SCHEMA_VERSION) {
    await backupBeforeMigration(prisma);
  }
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
  // Autor da baixa de venda em aberto (vendas antigas ficam sem autor).
  const saleCols = await prisma.$queryRawUnsafe("PRAGMA table_info(Sale)");
  const saleNames = new Set((saleCols || []).map((c) => c.name));
  if (!saleNames.has("settledById")) {
    await prisma.$executeRawUnsafe("ALTER TABLE Sale ADD COLUMN settledById TEXT");
    console.log("Migração: Sale.settledById adicionada.");
  }
  if (!saleNames.has("settledAt")) {
    await prisma.$executeRawUnsafe("ALTER TABLE Sale ADD COLUMN settledAt DATETIME");
    console.log("Migração: Sale.settledAt adicionada.");
  }
  // Índices das consultas quentes (idempotente, não apaga nada).
  for (const [name, table, columns] of INDEXES) {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "${name}" ON "${table}"(${columns})`
    );
  }
  // Módulo fiscal (opcional, desligado por padrão): colunas e tabela novas,
  // tudo aditivo — quem não usa não percebe diferença.
  const prodCols = await prisma.$queryRawUnsafe("PRAGMA table_info(Product)");
  const prodNames = new Set((prodCols || []).map((c) => c.name));
  for (const [col, type] of [
    ["ncm", "TEXT"], ["cfop", "TEXT"], ["origin", "INTEGER NOT NULL DEFAULT 0"],
    ["csosn", "TEXT"], ["unit", "TEXT NOT NULL DEFAULT 'UN'"],
    ["pisCst", "TEXT"], ["cofinsCst", "TEXT"], ["cest", "TEXT"],
  ]) {
    if (!prodNames.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN ${col} ${type}`);
    }
  }
  const setCols = await prisma.$queryRawUnsafe("PRAGMA table_info(Settings)");
  const setNames = new Set((setCols || []).map((c) => c.name));
  for (const [col, type] of [
    ["fiscalEnabled", "BOOLEAN NOT NULL DEFAULT false"],
    ["fiscalEnv", "TEXT NOT NULL DEFAULT 'homologacao'"],
    ["fiscalCrt", "INTEGER NOT NULL DEFAULT 1"],
    ["fiscalCityCode", "TEXT NOT NULL DEFAULT ''"],
    ["fiscalNfeSeries", "INTEGER NOT NULL DEFAULT 1"],
    ["fiscalNfceSeries", "INTEGER NOT NULL DEFAULT 1"],
    ["fiscalDpsSeries", "INTEGER NOT NULL DEFAULT 1"],
    ["nextNfeNumber", "INTEGER NOT NULL DEFAULT 1"],
    ["nextNfceNumber", "INTEGER NOT NULL DEFAULT 1"],
    ["nextDpsNumber", "INTEGER NOT NULL DEFAULT 1"],
    ["fiscalCsosn", "TEXT NOT NULL DEFAULT '102'"],
    ["fiscalCfop", "TEXT NOT NULL DEFAULT '5102'"],
    ["fiscalPisCst", "TEXT NOT NULL DEFAULT '49'"],
    ["fiscalCofinsCst", "TEXT NOT NULL DEFAULT '49'"],
    ["fiscalServiceCode", "TEXT NOT NULL DEFAULT ''"],
    ["fiscalNbs", "TEXT NOT NULL DEFAULT ''"],
    ["fiscalIssRate", "REAL NOT NULL DEFAULT 0"],
  ]) {
    if (!setNames.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Settings ADD COLUMN ${col} ${type}`);
    }
  }
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS "FiscalDocument" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "type" TEXT NOT NULL,
      "environment" TEXT NOT NULL DEFAULT 'homologacao',
      "provider" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDENTE',
      "series" INTEGER NOT NULL DEFAULT 1,
      "number" INTEGER NOT NULL,
      "accessKey" TEXT,
      "protocol" TEXT,
      "externalId" TEXT,
      "idempotencyKey" TEXT NOT NULL,
      "saleId" TEXT,
      "workOrderId" TEXT,
      "customerId" TEXT,
      "total" REAL NOT NULL DEFAULT 0,
      "rejectionReason" TEXT,
      "xmlPath" TEXT,
      "pdfPath" TEXT,
      "eventXmlPath" TEXT,
      "attempts" INTEGER NOT NULL DEFAULT 0,
      "nextRetryAt" DATETIME,
      "createdById" TEXT,
      "authorizedAt" DATETIME,
      "cancelledAt" DATETIME,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`
  );
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS "FiscalDocument_idempotencyKey_key" ON "FiscalDocument"("idempotencyKey")'
  );
  for (const [name, columns] of [
    ["FiscalDocument_status_createdAt_idx", "status, createdAt"],
    ["FiscalDocument_saleId_idx", "saleId"],
    ["FiscalDocument_workOrderId_idx", "workOrderId"],
    ["FiscalDocument_accessKey_idx", "accessKey"],
  ]) {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "${name}" ON "FiscalDocument"(${columns})`
    );
  }
  // Conformidade fiscal do produto + CPF opcional na nota (v4, aditivo).
  const prodCols4 = await prisma.$queryRawUnsafe("PRAGMA table_info(Product)");
  const prodNames4 = new Set((prodCols4 || []).map((c) => c.name));
  for (const [col, type] of [
    ["gtinTax", "TEXT"], ["taxUnit", "TEXT"],
    ["taxQtyFactor", "REAL NOT NULL DEFAULT 1"],
    ["icmsCst", "TEXT"], ["icmsRate", "REAL"], ["fcpRate", "REAL"],
    ["ipiCst", "TEXT"], ["ipiRate", "REAL"],
    ["pisRate", "REAL"], ["cofinsRate", "REAL"],
    ["benefitCode", "TEXT"], ["exTipi", "TEXT"],
    ["creditRate", "REAL"], ["baseReduction", "REAL"],
  ]) {
    if (!prodNames4.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN ${col} ${type}`);
    }
  }
  const setCols4 = await prisma.$queryRawUnsafe("PRAGMA table_info(Settings)");
  const setNames4 = new Set((setCols4 || []).map((c) => c.name));
  for (const [col, type] of [
    ["fiscalOrigin", "INTEGER NOT NULL DEFAULT 0"],
    ["fiscalUnit", "TEXT NOT NULL DEFAULT 'UN'"],
    ["fiscalTaxUnit", "TEXT NOT NULL DEFAULT ''"],
    ["fiscalIcmsCst", "TEXT NOT NULL DEFAULT '00'"],
    ["fiscalIcmsRate", "REAL NOT NULL DEFAULT 0"],
    ["fiscalPisRate", "REAL NOT NULL DEFAULT 0"],
    ["fiscalCofinsRate", "REAL NOT NULL DEFAULT 0"],
    ["fiscalIpiCst", "TEXT NOT NULL DEFAULT ''"],
    ["fiscalIpiRate", "REAL NOT NULL DEFAULT 0"],
    ["fiscalCreditRate", "REAL NOT NULL DEFAULT 0"],
    ["fiscalBaseReduction", "REAL NOT NULL DEFAULT 0"],
  ]) {
    if (!setNames4.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Settings ADD COLUMN ${col} ${type}`);
    }
  }
  const fdCols = await prisma.$queryRawUnsafe("PRAGMA table_info(FiscalDocument)");
  const fdNames = new Set((fdCols || []).map((c) => c.name));
  for (const col of ["recipientDocument", "recipientName"]) {
    if (!fdNames.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE FiscalDocument ADD COLUMN ${col} TEXT`);
    }
  }
  // Email de acompanhamento ao entrar na bancada (v5, aditivo): registro
  // do envio único por OS. OS antiga fica sem registro e não recebe
  // email retroativo (o gatilho é criar/entrar na bancada).
  const woCols5 = await prisma.$queryRawUnsafe("PRAGMA table_info(WorkOrder)");
  const woNames5 = new Set((woCols5 || []).map((c) => c.name));
  for (const [col, type] of [
    ["trackingEmailSentAt", "DATETIME"],
    ["trackingEmailStatus", "TEXT"],
    ["trackingEmailError", "TEXT"],
  ]) {
    if (!woNames5.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE WorkOrder ADD COLUMN ${col} ${type}`);
      console.log(`Migração: WorkOrder.${col} adicionada.`);
    }
  }
  // Parte 1 (v6, aditivo): modo Geral/Simples por usuário, peça interna
  // da OS (baixa/estorno) e preset fiscal do ramo. Nada é apagado;
  // usuário antigo nasce no Geral e item antigo sem baixa interna.
  const ucols6 = await prisma.$queryRawUnsafe("PRAGMA table_info(User)");
  const unames6 = new Set((ucols6 || []).map((c) => c.name));
  if (!unames6.has("uiMode")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE User ADD COLUMN uiMode TEXT NOT NULL DEFAULT 'GERAL'"
    );
    console.log("Migração: User.uiMode adicionada.");
  }
  const itemCols6 = await prisma.$queryRawUnsafe("PRAGMA table_info(WorkOrderItem)");
  const itemNames6 = new Set((itemCols6 || []).map((c) => c.name));
  for (const col of ["stockDeducted", "isWarranty"]) {
    if (!itemNames6.has(col)) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE WorkOrderItem ADD COLUMN ${col} BOOLEAN NOT NULL DEFAULT false`
      );
      console.log(`Migração: WorkOrderItem.${col} adicionada.`);
    }
  }
  const setCols6 = await prisma.$queryRawUnsafe("PRAGMA table_info(Settings)");
  const setNames6 = new Set((setCols6 || []).map((c) => c.name));
  if (!setNames6.has("fiscalBranchPreset")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE Settings ADD COLUMN fiscalBranchPreset TEXT NOT NULL DEFAULT ''"
    );
    console.log("Migração: Settings.fiscalBranchPreset adicionada.");
  }
  // Fase 1 comparativo (v7, aditivo): ocultar valores por usuário,
  // aparelho-mercadoria no estoque (IMEI único), financeiro completo
  // (pagar/receber, categoria, recorrência/parcelas, baixa parcial) e
  // pagamento múltiplo do PDV (SalePayment). Nada é apagado; conta
  // antiga vira PAGAR aberta e venda antiga vale pela forma gravada.
  const ucols7 = await prisma.$queryRawUnsafe("PRAGMA table_info(User)");
  if (!(ucols7 || []).some((c) => c.name === "hideValues")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE User ADD COLUMN hideValues BOOLEAN NOT NULL DEFAULT false"
    );
    console.log("Migração: User.hideValues adicionada.");
  }
  const prodCols7 = await prisma.$queryRawUnsafe("PRAGMA table_info(Product)");
  const prodNames7 = new Set((prodCols7 || []).map((c) => c.name));
  for (const [col, type] of [
    ["imei1", "TEXT"], ["imei2", "TEXT"], ["batteryHealth", "INTEGER"],
    ["deviceCondition", "TEXT"], ["deviceOrigin", "TEXT"],
    ["wholesalePrice", "REAL NOT NULL DEFAULT 0"],
  ]) {
    if (!prodNames7.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN ${col} ${type}`);
      console.log(`Migração: Product.${col} adicionada.`);
    }
  }
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS "Product_imei1_key" ON "Product"("imei1")'
  );
  await prisma.$executeRawUnsafe(
    'CREATE UNIQUE INDEX IF NOT EXISTS "Product_imei2_key" ON "Product"("imei2")'
  );
  const payCols7 = await prisma.$queryRawUnsafe("PRAGMA table_info(Payable)");
  const payNames7 = new Set((payCols7 || []).map((c) => c.name));
  for (const [col, type] of [
    ["customerId", "TEXT"], ["kind", "TEXT NOT NULL DEFAULT 'PAGAR'"],
    ["category", "TEXT"], ["paidAmount", "REAL NOT NULL DEFAULT 0"],
    ["paymentMethod", "TEXT"], ["recurrence", "TEXT"], ["groupId", "TEXT"],
    ["installmentNumber", "INTEGER"], ["installmentTotal", "INTEGER"],
  ]) {
    if (!payNames7.has(col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE Payable ADD COLUMN ${col} ${type}`);
      console.log(`Migração: Payable.${col} adicionada.`);
    }
  }
  // Conta antiga já paga: baixa cheia registrada para o relatório de
  // despesas enxergar o valor (paidAt antigo preservado).
  await prisma.$executeRawUnsafe(
    "UPDATE Payable SET paidAmount = amount WHERE status = 'PAGO' AND paidAmount = 0"
  );
  for (const [name, columns] of [
    ["Payable_kind_status_dueDate_idx", "kind, status, dueDate"],
    ["Payable_groupId_idx", "groupId"],
    ["Payable_category_idx", "category"],
  ]) {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "${name}" ON "Payable"(${columns})`
    );
  }
  const saleItemCols7 = await prisma.$queryRawUnsafe("PRAGMA table_info(SaleItem)");
  if (!(saleItemCols7 || []).some((c) => c.name === "imei")) {
    await prisma.$executeRawUnsafe("ALTER TABLE SaleItem ADD COLUMN imei TEXT");
    console.log("Migração: SaleItem.imei adicionada.");
  }
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS "SalePayment" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "saleId" TEXT NOT NULL,
      "userId" TEXT,
      "method" TEXT NOT NULL,
      "amount" REAL NOT NULL,
      "receivedAmount" REAL,
      "changeAmount" REAL NOT NULL DEFAULT 0,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SalePayment_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "SalePayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
    )`
  );
  for (const [name, columns] of [
    ["SalePayment_saleId_idx", "saleId"],
    ["SalePayment_method_createdAt_idx", "method, createdAt"],
  ]) {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "${name}" ON "SalePayment"(${columns})`
    );
  }
  // Caixa + PDV novo (v8, aditivo): conferência do fechamento por forma
  // de pagamento em JSON. Caixa antigo fica com vazio.
  const cashCols8 = await prisma.$queryRawUnsafe("PRAGMA table_info(CashRegister)");
  if (!(cashCols8 || []).some((c) => c.name === "countedByMethod")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE CashRegister ADD COLUMN countedByMethod TEXT NOT NULL DEFAULT ''"
    );
    console.log("Migração: CashRegister.countedByMethod adicionada.");
  }
  const setCols8 = await prisma.$queryRawUnsafe("PRAGMA table_info(Settings)");
  if (!(setCols8 || []).some((c) => c.name === "branch")) {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE Settings ADD COLUMN branch TEXT NOT NULL DEFAULT 'ASSISTENCIA'"
    );
    console.log("Migração: Settings.branch adicionada (assistência).");
  }
  // Fase 2 (v8, aditivo): crediário, devolução, checklist/assinatura.
  for (const [table, col, type] of [
    ["Customer", "creditLimit", "REAL NOT NULL DEFAULT 0"],
    ["Sale", "returnedAt", "DATETIME"],
    ["Sale", "returnReason", "TEXT"],
    ["WorkOrder", "checklistJson", "TEXT NOT NULL DEFAULT ''"],
    ["WorkOrder", "signatureData", "TEXT"],
    ["WorkOrder", "signedAt", "DATETIME"],
  ]) {
    const cols = await prisma.$queryRawUnsafe(`PRAGMA table_info(${table})`);
    if (!(cols || []).some((c) => c.name === col)) {
      await prisma.$executeRawUnsafe(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
      console.log(`Migração: ${table}.${col} adicionada.`);
    }
  }
  if (version < SCHEMA_VERSION) {
    await prisma.$executeRawUnsafe(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    console.log(`Esquema atualizado para a versão ${SCHEMA_VERSION}.`);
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
  await prisma.$executeRawUnsafe(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  console.log(`Banco inicializado (${statements.length} comandos).`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
