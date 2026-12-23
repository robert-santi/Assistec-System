// Prepara a pasta .next/standalone para o empacotamento Electron.
// - copia public/ e .next/static para dentro do standalone (docs do Next)
// - compila prisma/seed.ts para .next/standalone/seed.cjs (roda com node)
// - copia desktop/init-db.cjs e prisma/init.sql para o standalone
// - gera prisma/init.sql com `prisma migrate diff` (schema -> SQL SQLite)
import { cpSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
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

// O trace do Turbopack copia pacotes externos incompletos: do nodemailer
// só o package.json para .next/node_modules/nodemailer-<hash>/ (sem o
// dist/, o módulo de email quebra em runtime) e, da árvore do exceljs,
// vários pacotes só com package.json (uuid, unzipper, async...) — o
// "Exportar Excel" do estoque respondia 500 no app empacotado. Copia
// integral a árvore de dependências dos dois para node_modules do
// standalone e substitui as pastas traced <pacote>-<hash>.
{
  const externals = ["nodemailer", "exceljs", "node-forge", "xml-crypto"];
  const closure = new Set();
  const queue = [...externals];
  while (queue.length) {
    const pkg = queue.pop();
    if (closure.has(pkg) || pkg.startsWith("@types/")) continue;
    closure.add(pkg);
    try {
      const manifest = JSON.parse(
        readFileSync(join(root, "node_modules", pkg, "package.json"), "utf8")
      );
      for (const dep of Object.keys(manifest.dependencies || {})) queue.push(dep);
    } catch {
      /* pacote sem manifesto legível: copia o que houver */
    }
  }
  for (const pkg of closure) {
    const src = join(root, "node_modules", pkg);
    if (!existsSync(src)) continue;
    const dst = join(standalone, "node_modules", pkg);
    rmSync(dst, { recursive: true, force: true });
    mkdirSync(join(dst, ".."), { recursive: true });
    cpSync(src, dst, { recursive: true });
  }
  const tracedDir = join(standalone, ".next", "node_modules");
  if (existsSync(tracedDir)) {
    for (const entry of readdirSync(tracedDir)) {
      const pkg = externals.find((name) => entry.startsWith(`${name}-`));
      if (pkg) {
        rmSync(join(tracedDir, entry), { recursive: true, force: true });
        cpSync(join(root, "node_modules", pkg), join(tracedDir, entry), { recursive: true });
      }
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
