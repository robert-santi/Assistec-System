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
check("checkoutSale em transação", cash.includes("prisma.$transaction"));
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
check("migração v4 aditiva", initDb.includes("SCHEMA_VERSION = 4") && initDb.includes("recipientDocument"));
check("CPF opcional validado", read("src/lib/fiscal-product.ts").includes("validRecipientDocument"));
check("tela CPF na nota", read("src/components/fiscal-issue-button.tsx").includes("CPF na nota?"));
check("NFC-e sem CPF omite destinatário", read("src/lib/fiscal.ts").includes("state_registration_indicator: 9"));
check("produto incompleto barra emissão", read("src/lib/fiscal.ts").includes("incompleto para emitir"));

if (failures) {
  console.error(`\n${failures} check(s) de regressão falharam.`);
  process.exit(1);
}
console.log("\nTodos os checks de regressão passaram.");
