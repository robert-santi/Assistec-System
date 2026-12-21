// Prepara a pasta .next/standalone para o empacotamento Electron.
// - copia public/ e .next/static para dentro do standalone (docs do Next)
// - compila prisma/seed.ts para .next/standalone/seed.cjs (roda com node)
// - copia desktop/init-db.cjs e prisma/init.sql para o standalone
// - gera prisma/init.sql com `prisma migrate diff` (schema -> SQL SQLite)
import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");

if (!existsSync(join(standalone, "server.js"))) {
  console.error("standalone/server.js não encontrado — rode `npm run build` antes.");
  process.exit(1);
}

mkdirSync(join(standalone, "public"), { recursive: true });
cpSync(join(root, "public"), join(standalone, "public"), { recursive: true });
mkdirSync(join(standalone, ".next", "static"), { recursive: true });
cpSync(join(root, ".next", "static"), join(standalone, ".next", "static"), { recursive: true });

// O trace do standalone não copia o Prisma Client gerado (node_modules/.prisma,
// com o engine .so.node) nem o pacote bcryptjs completo — sem eles o servidor
// e os scripts de banco falham em runtime. Copia integral dos dois.
cpSync(join(root, "node_modules", ".prisma"), join(standalone, "node_modules", ".prisma"), { recursive: true });
cpSync(join(root, "node_modules", "bcryptjs"), join(standalone, "node_modules", "bcryptjs"), { recursive: true });

// O trace do Turbopack copia só o package.json do nodemailer para
// .next/node_modules/nodemailer-<hash>/ — sem o dist/, qualquer action
// que importa o módulo de email quebra em runtime ("Failed to load
// external module nodemailer"). Copia o pacote integral para lá e para
// node_modules do standalone.
cpSync(join(root, "node_modules", "nodemailer"), join(standalone, "node_modules", "nodemailer"), { recursive: true });
const tracedDir = join(standalone, ".next", "node_modules");
if (existsSync(tracedDir)) {
  for (const entry of readdirSync(tracedDir)) {
    if (entry.startsWith("nodemailer-")) {
      rmSync(join(tracedDir, entry), { recursive: true, force: true });
      cpSync(join(root, "node_modules", "nodemailer"), join(tracedDir, entry), { recursive: true });
    }
  }
}

// O trace não copia os runtimes de route handler do Next
// (app-route-turbo.runtime.prod.js) — sem eles TODA rota /api/* quebra
// no app empacotado ("Cannot find module next/dist/compiled/...").
// Em dev/standalone solto o Node acha o arquivo subindo a árvore até o
// node_modules do repo, por isso o bug só aparece empacotado.
{
  const srcDir = join(root, "node_modules", "next", "dist", "compiled", "next-server");
  const dstDir = join(standalone, "node_modules", "next", "dist", "compiled", "next-server");
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    if (entry.endsWith(".runtime.prod.js")) {
      copyFileSync(join(srcDir, entry), join(dstDir, entry));
    }
  }
}

execSync(
  "npx esbuild prisma/seed.ts --bundle --platform=node --format=cjs --external:@prisma/client --external:bcryptjs --outfile=.next/standalone/seed.cjs --log-level=warning",
  { stdio: "inherit" }
);

copyFileSync(join(root, "desktop", "init-db.cjs"), join(standalone, "init-db.cjs"));

execSync(
  "npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/init.sql",
  { stdio: "inherit" }
);
copyFileSync(join(root, "prisma", "init.sql"), join(standalone, "init.sql"));

console.log("Desktop pronto para empacotar (.next/standalone).");
