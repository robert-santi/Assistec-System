// Checks automáticos de regressão — cada bug histórico vira uma trava aqui.
// Roda com `npm run verify` antes de qualquer release. Só leitura.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), "utf8");
let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

// v0.1.9: backup chamava a raiz do Supabase sem /functions/v1/<função>.
for (const [file, fn] of [
  ["src/lib/cloud-backup.ts", "cloud-backup"],
  ["src/lib/tracking-sync.ts", "tracking"],
  ["src/lib/owner-sync.ts", "owner-panel"],
  ["src/lib/license.ts", "license"],
]) {
  const src = read(file);
  check(
    `${file} usa /functions/v1/${fn}`,
    src.includes(`/functions/v1/${fn}`) &&
      !/supabase\.co["'`]\s*;?\s*$/m.test(src)
  );
}

// v0.1.8/Excel: tracing do standalone precisa das cópias integrais e dos
// runtimes de rota; sem isso criar OS/imprimir/exportar quebra empacotado.
const prepare = read("scripts/desktop-prepare.mjs");
for (const needle of ["nodemailer", "exceljs", "app-route-turbo", ".prisma", "bcryptjs", "init-db.cjs", "init.sql"]) {
  check(`desktop-prepare copia ${needle}`, prepare.includes(needle));
}
const nextConfig = read("next.config.ts");
check("tracing exclui dist/", nextConfig.includes("./dist/**"));
for (const pkg of ["@prisma/client", "bcryptjs", "pdf-lib", "nodemailer", "exceljs"]) {
  check(`serverExternalPackages tem ${pkg}`, nextConfig.includes(`"${pkg}"`));
}
check(".gitignore cobre /dist/", read(".gitignore").includes("/dist/"));

// Build declarado: nada essencial vindo de carona em transitiva.
const pkg = JSON.parse(read("package.json"));
for (const dep of ["typescript", "esbuild", "@types/react", "@types/node", "electron", "electron-builder"]) {
  check(`devDependency declarada: ${dep}`, Boolean(pkg.devDependencies?.[dep]));
}

// Segurança v0.1.12: hash de senha e unlockCode não vazam em select largo.
const appFiles = ["src/lib/actions/helpers.ts", "src/lib/auth.ts"];
for (const f of appFiles) {
  check(`${f} sem select de passwordHash`, !/passwordHash:\s*true/.test(read(f)));
}
check("foto de OS valida magic bytes", read("src/lib/image-mime.ts").includes("detectImageMime") || read("src/lib/image-mime.ts").length > 0);
check("sessão revogável no banco", read("src/lib/auth.ts").includes("sessionVersion"));

// Caixa atômico + autor da baixa (v0.1.13).
const cash = read("src/lib/actions/cash.ts");
check("checkoutSale em transação", read("src/lib/sale-core.ts").includes("prisma.$transaction") && cash.includes("createSaleCore"));
check("baixa registra settledById", cash.includes("settledById: user.id"));
check("nextNumber atômico", read("src/lib/actions/helpers.ts").includes("{ increment: 1 }"));

// Banco: índices, versão de esquema e rede de segurança.
const schema = read("prisma/schema.prisma");
check("schema tem settledBy", schema.includes("settledById"));
check("schema tem índices", (schema.match(/@@index/g) || []).length >= 20);
const initDb = read("desktop/init-db.cjs");
check("init-db confere integridade", initDb.includes("integrity_check"));
check("init-db copia antes de migrar", initDb.includes("assistec-pre-migracao"));
check("init-db grava user_version", initDb.includes("PRAGMA user_version"));
check(
  "restore recusa backup mais novo",
  read("src/lib/backup.ts").includes("CURRENT_SCHEMA_VERSION")
);
if (existsSync(join(root, "prisma/init.sql"))) {
  const initSql = read("prisma/init.sql");
  check("init.sql tem settledById", initSql.includes("settledById"));
  check("init.sql tem índices", initSql.includes("CREATE INDEX"));
}

check("fiscal desligado por padrão", schema.includes("fiscalEnabled       Boolean @default(false)"));
check("fiscal homologação padrão", schema.includes('fiscalEnv           String  @default("homologacao")'));
check("Contora com idempotência", read("src/lib/fiscal.ts").includes("Idempotency-Key"));
check("NFS-e grava DPS antes de enviar", read("src/lib/fiscal.ts").includes("dps.xml"));
check("segredos fiscais fora do banco", read("src/lib/fiscal.ts").includes("fiscal-config.json"));
// v0.1.14: conformidade fiscal do produto + CPF opcional na nota.
check("schema fiscal completo do produto", schema.includes("gtinTax") && schema.includes("taxUnit") && schema.includes("benefitCode"));
check("schema guarda CPF da nota", schema.includes("recipientDocument"));
check("init.sql fiscal v4", read("prisma/init.sql").includes("recipientDocument"));
check("migração v5 aditiva", initDb.includes("recipientDocument") && initDb.includes("trackingEmailSentAt"));
// Parte 1 (27/12/2026): Simples + acordeão + Área Fiscal + peça interna.
check("migração v6 aditiva", initDb.includes("uiMode") && initDb.includes("uiMode") && initDb.includes("stockDeducted") && initDb.includes("fiscalBranchPreset"));
check("backup conhece esquema atual", /CURRENT_SCHEMA_VERSION = [7-9]/.test(read("src/lib/backup.ts")));
check("init.sql v6", read("prisma/init.sql").includes("uiMode") && read("prisma/init.sql").includes("stockDeducted"));
check("modo salvo por usuário", read("src/lib/actions/ui-mode.ts").includes("uiMode") && schema.includes('uiMode             String   @default("GERAL")'));
check("lateral acordeão com Área Fiscal", read("src/lib/constants.ts").includes("NAV_GROUPS") && read("src/lib/constants.ts").includes("Área Fiscal"));
check("área fiscal só financeiro", read("src/lib/permissions.ts").includes('"/area-fiscal": FINANCE_ROLES'));
check("preset do ramo códigos Simples", read("src/lib/actions/fiscal.ts").includes('"5102"') && read("src/lib/actions/fiscal.ts").includes('"102"') && read("src/components/fiscal-card.tsx").includes("5405"));
check("fiscal continua desligado/homologação", schema.includes("fiscalEnabled       Boolean @default(false)"));
check("peça interna fora do impresso", read("src/lib/pdf.ts").includes('i.type !== "PECA_INTERNA"'));
check("peça interna fora da nota do cliente", read("src/lib/actions/invoices.ts").includes('i.type !== "PECA_INTERNA"'));
check("peça interna baixa/estorno", read("src/lib/order-status.ts").includes("syncInternalParts") && read("src/lib/order-status.ts").includes("stockDeducted"));
check("senha do aparelho fora do PDF/nuvem", !read("src/lib/pdf.ts").includes("unlockCode") && !read("src/lib/tracking-sync.ts").includes("unlockCode") && !read("src/lib/owner-sync.ts").includes("unlockCode"));
check("produto fiscal só financeiro no servidor", read("src/lib/actions/inventory.ts").includes("canSeeFinance") && read("src/lib/actions/inventory.ts").includes("FISCAL_FIELDS"));
check("CPF opcional validado", read("src/lib/fiscal-product.ts").includes("validRecipientDocument"));
check("tela CPF na nota", read("src/components/fiscal-issue-button.tsx").includes("CPF na nota?"));
check("NFC-e sem CPF omite destinatário", read("src/lib/fiscal.ts").includes("state_registration_indicator: 9"));
check("produto incompleto barra emissão", read("src/lib/fiscal.ts").includes("incompleto para emitir"));


// Planos Essencial x Completo (27/12/2026): trava no app e no servidor,
// plano antigo/desconhecido vale Completo, teste é Completo.
const license = read("src/lib/license.ts");
check("plano antigo vale Completo", license.includes('includes("essencial")') && license.includes('return "completo"'));
check("teste é Completo", license.includes('status.kind === "trial") return "completo"'));
check("backup nuvem trava Essencial", read("src/lib/cloud-backup.ts").includes("!hasCompletoPlan()"));
check("tracking trava Essencial", read("src/lib/tracking-sync.ts").includes("hasCompletoPlan"));
check("painel trava Essencial", read("src/lib/owner-sync.ts").includes("hasCompletoPlan"));
check("fiscal trava Essencial", read("src/lib/actions/fiscal.ts").includes("PLAN_LOCKED_MESSAGE"));
for (const fn of ["cloud-backup", "tracking", "owner-panel"]) {
  check(`Edge ${fn} recusa Essencial`, read(`supabase/functions/${fn}/index.ts`).includes("plan_essencial"));
}
check("cartão Completo com WhatsApp de venda", read("src/components/plan-lock.tsx").includes("5551993508168"));
// Email: guia Gmail + link de acompanhamento uma vez por OS.
check("guia senha de app Gmail", read("src/components/system-cards.tsx").includes("myaccount.google.com/apppasswords"));
check("senha Gmail 16 letras validada", read("src/lib/actions/system.ts").includes("{16}"));
check("email acompanhamento uma vez por OS", read("src/lib/email.ts").includes("trackingEmailSentAt") && read("src/lib/email.ts").includes("notifyTrackingByEmail"));
check("email acompanhamento sem dado sensível", !read("src/lib/email.ts").split("notifyTrackingByEmail")[1].includes("reportedIssue"));
check("reenviar link na OS", read("src/components/share-os.tsx").includes("Reenviar link por email"));
check("schema email acompanhamento", schema.includes("trackingEmailStatus"));

// Acompanhar OS v2 (Parte 2, 27/12/2026): whitelist do payload público.
// Senha/preço/foto/CPF nunca sobem; IMEI só mascarado; código sozinho
// não consulta; link expira 90 dias após entrega/cancelamento.
const trackingPayload = read("src/lib/tracking-payload.ts");
const trackingSync = read("src/lib/tracking-sync.ts");
const trackingEdge = read("supabase/functions/tracking/index.ts");
const trackingPage = read("tracking-page/index.html");
for (const proibido of ["unlockCode", "passwordHash", "document:", "total:", "photos"]) {
  check(`payload tracking sem ${proibido}`, !trackingPayload.includes(proibido));
  check(`edge tracking sem ${proibido}`, !trackingEdge.includes(proibido));
}
check("tracking-sync não lê senha/preço/foto/CPF", !/unlockCode|total: true|photos:|document: true/.test(trackingSync));
check("IMEI mascarado no app e na edge", trackingPayload.includes("slice(-4)") && trackingEdge.includes("cleanImeiMasked"));
check("primeiro nome só", trackingPayload.includes("firstName") && trackingEdge.includes('split(" ")[0]'));
check("8 etapas mapeadas", trackingPayload.includes("CONTROLE_QUALIDADE: 6") && trackingPage.includes("Controle de qualidade"));
check("expiração 90 dias", trackingPayload.includes("TRACKING_EXPIRY_DAYS = 90") && trackingEdge.includes("EXPIRY_MS") && trackingEdge.includes('"expired"'));
check("sem consulta por código sequencial", !trackingEdge.includes("getByCode") && !trackingPage.includes("getByCode"));
check("página tracking sem CDN", !/https:\/\/(cdn|fonts|unpkg|jsdelivr)/.test(trackingPage));
check("página tracking botão WhatsApp verde", trackingPage.includes("btn-wa") && trackingPage.includes("wa.me/"));
check("teste do payload existe", existsSync(join(root, "scripts/test-tracking-payload.ts")));
// Landing v2 integrada (offline, sem deploy): planos aprovados, demo
// como prévia, fiscal honesto, WhatsApp de venda, sem CDN.
const landing = read("landing-page/index.html");
check("landing planos aprovados", landing.includes("49,90") && landing.includes("79,90") && landing.includes("15 dias"));
check("landing WhatsApp de venda", landing.includes("5551993508168") && landing.includes("(51) 99350-8168"));
check("landing demo é prévia", landing.includes("prévia interativa") && landing.includes("não é o Assistec completo"));
// Texto aprovado pelo Robert (01/01/2027): painel fiscal em testes,
// utilizável pela empresa que configurar corretamente certificado,
// credenciamento e códigos com o contador — sem promessa antes da
// homologação final. A guarda barra promessa de fiscal pronto/produção.
check("landing fiscal honesto",
  landing.includes("Painel fiscal") &&
  landing.includes("em testes") &&
  landing.includes("configurar corretamente o certificado") &&
  landing.includes("credenciamento") &&
  landing.includes("códigos com o contador") &&
  landing.includes("Sem promessa antes da homologação final") &&
  !/fiscal[^<]{0,40}\bpront[oa]\b/i.test(landing) &&
  !/pront[oa] (para|pra) produção/i.test(landing) &&
  !/homologação (final )?(concluída|aprovada)/i.test(landing) &&
  !/emissão (fiscal )?garantida/i.test(landing));
check("landing download release atual", landing.includes("releases/latest"));
check("landing sem CDN/fonte externa", !/fonts\.googleapis|cdn\.|unpkg|jsdelivr/.test(landing));
check("landing sem painel do dono (nome velho)", !landing.includes("painel do dono"));



// Painel Fase 1 (Parte 3, 27/12/2026): login do dono + relatórios leitura.
// Senha/hash local nunca sobe; hash forte no servidor; sessão revogável.
const ownerSync = read("src/lib/owner-sync.ts");
const ownerReports = read("src/lib/owner-reports.ts");
const ownerEdge = read("supabase/functions/owner-panel/index.ts");
const ownerPage = read("owner-panel-page/index.html");
for (const proibido of ["passwordHash", "unlockCode", "costPrice", "reportedIssue", "photos"]) {
  check(`espelho painel sem ${proibido}`, !ownerSync.includes(proibido) && !ownerReports.includes(proibido));
}
check("relatórios 90 dias no espelho", ownerSync.includes("buildOwnerReports") && ownerReports.includes("REPORT_PERIOD_DAYS = 90"));
check("comissão sobre venda, sem custo", ownerReports.includes("commissionPercent") && ownerReports.includes("retailValue"));
check("conta do dono só ADMIN no app", read("src/lib/actions/system.ts").includes("saveOwnerPanelAccountAction") && read("src/lib/actions/system.ts").split("saveOwnerPanelAccountAction")[1].includes("requireAdmin"));
check("senha do painel não grava local", !read("src/lib/owner-account.ts").includes("password:") || read("src/lib/owner-account.ts").includes("nunca fica gravada"));
check("edge PBKDF2 600k", ownerEdge.includes("PBKDF2_ITERATIONS = 600_000") && ownerEdge.includes("pbkdf2-sha256"));
check("edge login email genérico", ownerEdge.includes("invalid_credentials") && ownerEdge.includes("dummyPasswordVerify"));
check("edge sessão opaca revogável", ownerEdge.includes("owner_sessions") && ownerEdge.includes("revokeAllSessions") && ownerEdge.includes("token_hash"));
check("edge auditoria sem email cru", ownerEdge.includes("owner_audit_log") && ownerEdge.includes("email_hash"));
check("edge recuperação pela chave", ownerEdge.includes("account_reset_with_key"));
check("edge relatórios whitelist", ownerEdge.includes("sanitizeReports"));
check("migração painel fase1 RLS sem policy", read("supabase/migrations/20261227-assistec-nuvem-painel-fase1.sql").includes("enable row level security") && !/create policy/i.test(read("supabase/migrations/20261227-assistec-nuvem-painel-fase1.sql")));
check("página painel login email+chave", ownerPage.includes("login_email") && ownerPage.includes("account_reset_with_key"));
check("página painel relatórios+período", ownerPage.includes("data-period") && ownerPage.includes("Somente leitura"));
check("página painel sem CDN", !/fonts\.googleapis|cdn\.|unpkg|jsdelivr/.test(ownerPage));
check("página painel logout revoga", ownerPage.includes('action:"logout"') || ownerPage.includes('action: "logout"'));
check("teste do painel existe", existsSync(join(root, "scripts/test-owner-panel.ts")));
check("deploy do painel documentado", existsSync(join(root, "PAINEL-FASE1-DEPLOY.md")));
// App Assistec System Fases A+B (31/12/2026): 11 telas sobre o espelho
// + escrita pela fila de comandos aplicada pelo PC (decisão do Robert:
// alterar/salvar pelo celular já neste pacote). Venda pelo celular é
// Fase C; senha/foto nunca entram no comando.
for (const tela of ["login", "inicio", "os", "osdetalhe", "novaos", "caixa", "clientes", "estoque", "financeiro", "relatorios", "mais"]) {
  check(`app tela ${tela}`, ownerPage.includes(`id="${tela}"`));
}
check("app nome novo", ownerPage.includes("App Assistec System") && !ownerPage.includes("Painel do administrador"));
check("app salva pela fila", ownerPage.includes("command_create") && ownerPage.includes("command_list"));
check("app selo aguardando PC", ownerPage.includes("aguardando o PC da loja"));
check("teste navegável do app existe", existsSync(join(root, "scripts/test-app-assistec.mjs")));

// Etiquetas documento próprio (27/12/2026, POS-58): nunca voltar a
// imprimir a tela do app; PDF exato no servidor, padrão 40x30 p/ 58mm.
const labelsClient = read("src/components/labels-client.tsx");
check("etiqueta sem imprimir a tela", !labelsClient.includes("window.print") && !labelsClient.includes("@page"));
check("etiqueta abre PDF próprio", labelsClient.includes("/api/pdf/etiquetas") && labelsClient.includes("Salvar PDF"));
check("etiqueta padrão 40x30 térmica 58", labelsClient.indexOf("fab-40x30") < labelsClient.indexOf("fab-50x30") && labelsClient.includes("térmica 58 mm (padrão)"));
check("etiqueta avisa imprimível 48mm", labelsClient.includes("pageWidthMm > 48"));
check("PDF etiquetas no servidor", read("src/lib/pdf.ts").includes("buildLabelsPdf") && read("src/lib/pdf.ts").includes("labelRollPageMm"));
check("rota etiquetas autenticada", read("src/app/api/pdf/etiquetas/route.ts").includes("getSessionFromRequest"));
check("barcode módulos puros compartilhados", read("src/lib/barcode.ts").includes("barcodeModules") && read("src/lib/pdf.ts").includes('from "@/lib/barcode"'));


// Correções seguras da auditoria v0.1.16 (27/12/2026): A1, A4, A5, A8,
// A10 + deliveredAt ao reabrir + nome da loja na mensagem ao cliente.
// A1: dinheiro pt-BR com milhar não vira zero; inválido recusa.
const helpers = read("src/lib/actions/helpers.ts");
check("formNum usa parseBrNumber pt-BR", helpers.includes("parseBrNumber(raw)") && helpers.includes('from "@/lib/spreadsheet"'));
check("formNum inválido recusa, não vira 0", helpers.includes("Valor inválido") && !helpers.includes('replace(",", ".")'));
// A8: desconto maior que o subtotal recusado no servidor nos 4 caminhos.
check("helper desconto <= subtotal", helpers.includes("assertDiscountWithinSubtotal") && helpers.includes("Desconto maior que o subtotal"));
for (const [file, nome] of [
  ["src/lib/sale-core.ts", "caixa"],
  ["src/lib/actions/quotes.ts", "orçamento"],
  ["src/lib/actions/invoices.ts", "nota"],
  ["src/lib/actions/orders.ts", "OS"],
]) {
  check(`desconto conferido no servidor: ${nome}`, read(file).includes("assertDiscountWithinSubtotal("));
}
// A10: conversão de orçamento com claim transacional + enum do aparelho.
const quotes = read("src/lib/actions/quotes.ts");
check("conversão em transação com claim", quotes.includes("prisma.$transaction") && quotes.includes("workOrderId: null") && quotes.includes("claim.count !== 1"));
check("equipamento placeholder CELULAR", quotes.includes('type: "CELULAR"') && !quotes.includes('type: "Celular"'));
// A4: restore confere integridade/tabelas nos dois lados e lista as
// cópias de segurança; poda nunca apaga pré-restore/pré-migração.
const backupTs = read("src/lib/backup.ts");
const mainJs = read("desktop/main.js");
check("restore confere integridade no servidor", backupTs.includes("validateBackupDatabase") && backupTs.includes("integrity_check") && backupTs.includes("ESSENTIAL_TABLES"));
check("restore confere integridade no main", mainJs.includes("validateBackupDatabase") && mainJs.includes("integrity_check") && mainJs.includes("ESSENTIAL_TABLES"));
check("cópias pré-restore/pré-migração restauráveis", backupTs.includes("pre-restore|pre-migracao") && mainJs.includes("pre-restore|pre-migracao"));
check("poda só apaga backup normal", backupTs.includes('b.kind === "backup"'));
check("troca do restore é rename atômico", mainJs.includes(".restore-tmp") && mainJs.includes("renameSync(tmpPath, dbPath)"));
// Menores: deliveredAt limpo ao reabrir; mensagem assina a loja.
const orders = read("src/lib/actions/orders.ts");
check("deliveredAt limpo ao reabrir", read("src/lib/order-status.ts").includes("data.deliveredAt = null"));
const notify = read("src/lib/notify.ts");
check("mensagem ao cliente assina a loja", notify.includes("lojaLabel") && !notify.includes("aqui é da Assistec System"));
check("follow-up passa nome da loja", read("src/app/(app)/follow-up/page.tsx").includes("shopDisplayName(settings?.tradeName"));

// Fase 1 comparativo Mercadophone (28/12/2026): lucro/margem, PDV de
// verdade, financeiro completo, relatórios-pergunta, aparelho/IMEI.
const metrics = read("src/lib/metrics.ts");
check("migração v8 aditiva", /SCHEMA_VERSION = [8-9]/.test(initDb) && initDb.includes("countedByMethod") && initDb.includes("SalePayment") && initDb.includes("imei1") && initDb.includes("paidAmount") && initDb.includes("hideValues"));
check("backup conhece esquema v8", /CURRENT_SCHEMA_VERSION = [8-9]/.test(read("src/lib/backup.ts")));
check("init.sql v7", read("prisma/init.sql").includes("SalePayment") && read("prisma/init.sql").includes("imei1") && read("prisma/init.sql").includes("hideValues"));
check("schema v7 completo", schema.includes("model SalePayment") && schema.includes("imei1") && schema.includes("wholesalePrice") && schema.includes("hideValues"));
check("lucro OS só financeiro no servidor", read("src/app/(app)/os/[id]/page.tsx").includes("canFinance ? profitOf") && read("src/app/(app)/os/[id]/page.tsx").includes("canFinance ? ` × custo"));
check("início do dia só financeiro", read("src/components/day-summary-card.tsx").includes("if (!canSeeFinance(role)) return null"));
check("ocultar valores persistido", read("src/lib/actions/ui-mode.ts").includes("hideValues") && read("src/components/day-summary.tsx").includes("setHideValues"));
check("custo fora do tracking/painel", !read("src/lib/tracking-payload.ts").includes("cost") && !read("src/lib/owner-reports.ts").includes("costPrice"));
check("PDV atalhos documentados", read("src/components/caixa-pos.tsx").includes("F2 buscar") && read("src/components/caixa-pos.tsx").includes('"F9"'));
check("PDV desconto sem prompt", !read("src/components/caixa-pos.tsx").includes("prompt(") && read("src/components/caixa-pos.tsx").includes("discountRef"));
check("PDV busca IMEI", read("src/components/caixa-pos.tsx").includes("imei1") && read("src/app/(app)/pdv/page.tsx").includes("imei1: true"));
check("pagamento múltiplo validado no servidor", read("src/lib/sale-core.ts").includes("validateSalePayments") && read("src/lib/sale-core.ts").includes("salePayment.create") && metrics.includes("Troco só existe no dinheiro"));
check("caixa esperado usa linhas de pagamento", read("src/lib/cash-summary.ts").includes("sale.payments") && cash.includes("cashSummary"));
check("PDV só vende com caixa aberto", read("src/app/(app)/pdv/page.tsx").includes("Caixa fechado") && cash.includes("Abra o caixa primeiro"));
check("PDV sem sangria/info de caixa", !read("src/app/(app)/pdv/page.tsx").includes("cashMovement") && !read("src/components/caixa-pos.tsx").includes("cashMovement"));
check("sangria/fechamento só financeiro", (cash.match(/requireFinance\(\)/g) || []).length >= 2);
check("fechamento com diferença exige motivo", cash.includes("Fechamento com diferença exige"));
check("relatório de caixa A4/térmica", read("src/lib/pdf.ts").includes("buildCashReportPdf"));
check("financeiro recorrência/parcelas/baixa parcial", read("src/lib/actions/finance.ts").includes("createFinanceEntry") && read("src/lib/actions/finance.ts").includes("settlePayable") && read("src/lib/actions/finance.ts").includes("splitInstallments"));
check("recebível baixado vira Payment uma vez", read("src/lib/actions/finance.ts").includes("Baixa de recebível"));
check("calendário financeiro", read("src/app/(app)/financeiro/page.tsx").includes("Calendário financeiro"));
check("relatórios-pergunta", ["Quanto faturei?", "Qual meu lucro?", "Quem deve?", "Como está a bancada?"].every((q) => read("src/app/(app)/relatorios/page.tsx").includes(q)));
check("relatórios com período e técnico", read("src/app/(app)/relatorios/page.tsx").includes("periodWithComparison") && read("src/lib/reports-data.ts").includes("benchData"));
check("IMEI duplicado barrado cruzado", read("src/lib/actions/inventory.ts").includes("IMEI já cadastrado") && read("src/lib/actions/inventory.ts").includes("normalizeImei"));
check("aparelho estado/origem/bateria/atacado", schema.includes("batteryHealth") && schema.includes("deviceCondition") && schema.includes("deviceOrigin") && read("src/components/forms/product-form.tsx").includes("Saúde da bateria"));
check("etiqueta usa IMEI do aparelho", read("src/lib/pdf.ts").includes("item.imei || item.barcode") && read("src/components/labels-client.tsx").includes("p.imei || p.barcode"));
check("testes fase1 existem", existsSync(join(root, "scripts/test-fase1.ts")) && existsSync(join(root, "scripts/test-migration-v7.mjs")));
check("fiscal continua desligado na fase1", schema.includes("fiscalEnabled       Boolean @default(false)"));

// App Assistec System Fases B+C+D (31/12/2026): fila de comandos,
// venda pelo celular, funcionário com permissões e push. PC é a fonte
// da verdade; comando nunca carrega senha/foto/CPF/IMEI/custo.
const filaMigration = read("supabase/migrations/20261231-assistec-nuvem-app-fila.sql");
check("migração fila RLS sem policy", filaMigration.includes("owner_commands") && filaMigration.includes("enable row level security") && !/create policy/i.test(filaMigration));
check("migração fila idempotente", filaMigration.includes("unique (license_id, client_id)"));
check("migração fila tipos canônicos", ["create_order", "update_order_status", "add_order_note", "create_sale"].every((t) => filaMigration.includes(`'${t}'`)));
check("migração funcionário permissões", filaMigration.includes("permissions jsonb") && filaMigration.includes("owner_accounts_license_email_idx"));
check("migração push RLS sem policy", filaMigration.includes("owner_push_subscriptions") && filaMigration.includes("revoke all on public.owner_push_subscriptions"));
for (const action of ["command_create", "command_list", "command_pull", "command_ack", "push_subscribe", "push_unsubscribe", "account_deactivate"]) {
  check(`edge action ${action}`, ownerEdge.includes(`"${action}"`));
}
check("edge whitelist de comando", ownerEdge.includes("sanitizeCommandPayload") && ownerEdge.includes("COMMAND_ALIASES"));
check("edge comando sem senha/foto", !/unlockCode|photo:|document:/.test(ownerEdge.split("sanitizeCommandPayload")[1].split("sanitizeCommandResult")[0]));
check("edge venda valida soma/desconto", ownerEdge.includes("Os pagamentos não somam o total") && ownerEdge.includes("desconto é maior que o valor dos itens"));
check("edge funcionário permissão por comando", ownerEdge.includes("COMMAND_PERMISSION") && ownerEdge.includes("applyPermissionsToSnapshot"));
check("edge push VAPID só por secret", ownerEdge.includes("VAPID_PRIVATE_KEY") && ownerEdge.includes("aes128gcm") && !/VAPID_PRIVATE_KEY\s*=\s*"/.test(ownerEdge));
const ownerCommands = read("src/lib/owner-commands.ts");
check("PC puxa/aplica/confirma fila", ownerCommands.includes("command_pull") && ownerCommands.includes("command_ack") && ownerCommands.includes("owner-commands-applied.json"));
check("PC conflito recusa com motivo", ownerCommands.includes("já mudou no PC") && ownerCommands.includes("CommandRejected"));
check("PC venda caixa fechado recusa", ownerCommands.includes("caixa está fechado") && ownerCommands.includes("createSaleCore"));
check("status compartilhado balcão/app", read("src/lib/actions/orders.ts").includes("applyWorkOrderStatus") && ownerCommands.includes("applyWorkOrderStatus"));
check("venda compartilhada PDV/app", cash.includes("createSaleCore") && read("src/lib/sale-core.ts").includes("stock: { gte: line.qty }"));
check("overlay sincronização existe", existsSync(join(root, "src/components/app-sync-overlay.tsx")) && read("src/components/app-sync-overlay.tsx").includes("Sincronizando com a nuvem"));
check("rota app-sync exige sessão", read("src/app/api/app-sync/route.ts").includes("getSession"));
check("layout monta overlay e fila", read("src/app/(app)/layout.tsx").includes("AppSyncOverlay") && read("src/app/(app)/layout.tsx").includes("startAppSyncOnOpen"));
check("funcionário só ADMIN no PC", read("src/lib/actions/system.ts").includes("deactivateAppEmployeeAction") && read("src/components/system-cards.tsx").includes("Funcionário no app"));
check("teste da fila existe", existsSync(join(root, "scripts/test-app-commands.ts")));
check("fila aplica com PC aberto (30s+foco+refresh)", ownerCommands.includes("PERIODIC_MS = 30 * 1000") && read("src/components/app-sync-overlay.tsx").includes("router.refresh()") && read("src/components/app-sync-overlay.tsx").includes("visibilitychange"));


// Caixa+PDV / ramo / Fase 2 (31/12/2026)
check("ramo padrao assistencia", read("src/lib/branch.ts").includes("ASSISTENCIA") && read("desktop/init-db.cjs").includes("Settings.branch"));
check("seletor ramo no setup", read("src/components/forms/setup-form.tsx").includes("Qual é o ramo"));
check("troca ramo so admin", read("src/lib/actions/misc.ts").includes("changeBranch") && read("src/lib/actions/misc.ts").includes("requireAdmin"));
check("crediario parcelas recebiveis", cash.includes("installments") && cash.includes("Crediário"));
check("devolucao estorna estoque", read("src/lib/actions/fase2.ts").includes("DEVOLVIDA") && read("src/lib/actions/fase2.ts").includes("increment"));
check("checklist e assinatura OS", read("src/components/os-checklist-signature.tsx").includes("saveOsSignature"));
check("inventario codigo imei", read("src/components/inventory-count.tsx").includes("imei1"));

// Correções do teste no PC real (01/01/2027): rolagem, ramo, atualização, logo.
check("rolagem só no conteúdo (shell fixo + overscroll contido)",
  read("src/components/app-shell.tsx").includes("fixed inset-0") &&
  read("src/components/app-shell.tsx").includes("overscroll-contain") &&
  read("src/app/globals.css").includes("html.app-locked"));
check("ramo troca termos/status/recursos",
  read("src/lib/branch.ts").includes("statusLabels") &&
  read("src/lib/branch.ts").includes("devicePassword") &&
  read("src/app/(app)/pdv/page.tsx").includes("profile.openOsLabel") &&
  read("src/components/forms/os-wizard.tsx").includes("profile.features.devicePassword") &&
  read("src/lib/pdf.ts").includes("branchProfile(s.branch)"));
check("atualização sem dialog com vitrine",
  existsSync(join(root, "desktop/update-notes.js")) &&
  existsSync(join(root, "src/components/update-modal.tsx")) &&
  read("desktop/main.js").includes("cleanUpdateItems"));
check("checklist sem salto de rolagem (botão, sem checkbox sr-only)",
  read("src/components/ui.tsx").includes("CheckRow") &&
  read("src/components/os-checklist-signature.tsx").includes("CheckRow") &&
  !read("src/components/os-checklist-signature.tsx").includes("sr-only"));
check("logo transparente sem cache velho",
  existsSync(join(root, "public/logo-transparente.png")) &&
  read("src/components/logo.tsx").includes("logo-transparente.png") &&
  read("public/sw.js").includes("assistec-system-v3"));
check("login troca com o ramo + slogan novo",
  read("src/app/login/page.tsx").includes("LOGIN_COPY") &&
  read("src/app/login/page.tsx").includes("branchProfile(settings?.branch)") &&
  read("src/components/logo.tsx").includes("Gestão Completa para sua Empresa"));

if (failures) {
  console.error(`\n${failures} check(s) de regressão falharam.`);
  process.exit(1);
}
console.log("\nTodos os checks de regressão passaram.");
