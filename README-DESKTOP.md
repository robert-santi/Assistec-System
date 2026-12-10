# Assistec System — Desktop (Windows, offline)

Versão instalável do Assistec System para Windows. Roda 100% offline: o
programa embute o servidor e o banco de dados (SQLite) no próprio PC — sem
Netlify, sem Neon, sem internet. Mesmas telas e funções da versão web (OS,
clientes, equipamentos, estoque, caixa, financeiro, orçamentos, notas,
fornecedores, follow-up, PDFs e acompanhamento do cliente).

> Esta pasta é a **edição desktop**. A versão web (Netlify/Neon) continua em
> `~/workspace/repos/assistec-system/` e não foi alterada.

## Instalar (Windows)

1. Rode o instalador `Assistec System Setup <versão>.exe` (pasta `dist/`).
2. Abra o programa pelo atalho da área de trabalho ou do menu Iniciar.
3. Na primeira execução ele cria sozinho o banco de dados em
   `%APPDATA%\Assistec System\assistec.db` e abre a tela de **primeiro
   acesso**: crie o usuário administrador com nome, e-mail e senha (mínimo
   6 caracteres). Não existe login padrão — guarde bem a senha, porque sem
   ela não há como entrar.
4. Quem já instalou uma versão anterior e já tem usuário continua entrando
   com o login de sempre; a tela de primeiro acesso só aparece quando o
   banco ainda não tem nenhum usuário.

Os dados ficam no PC de quem instalou. Para backup, copie o arquivo
`%APPDATA%\Assistec System\assistec.db` (com o programa fechado).

## Atualização automática (dentro do programa)

Ao abrir, o programa verifica em silêncio se há versão nova. Se não houver,
nada aparece. Se houver:

1. Aparece uma janela com as **novidades e mudanças da versão** e os botões
   **Atualizar agora** / **Depois**.
2. Só depois de clicar em **Atualizar agora** o programa baixa a atualização.
3. Quando termina, ele pergunta se pode reiniciar para instalar.

Também dá para verificar manualmente: **Configurações → Atualizações →
Verificar atualizações** (ou no menu Ajuda → Verificar atualizações).

### Configurar o feed de releases (só precisa fazer uma vez)

As atualizações vêm do GitHub Releases. O repositório está configurado num
único lugar:

- `desktop/update.json` — `owner` e `repo` do GitHub.
- O mesmo `owner`/`repo` está no `publish` do `package.json`.

Hoje os dois estão com placeholder (`SEU-USUARIO-GITHUB` /
`assistec-system-desktop`): **enquanto estiver assim, a verificação fica
desligada** e o programa avisa isso no log. Para ligar, crie o repositório
no GitHub e troque os dois lugares pelo owner/repo reais. Não publique
nada sem trocar — o programa procuraria releases no lugar errado.

## Publicar uma atualização (para o responsável)

Pré-requisito: Node.js 20+, Git e uma conta GitHub com acesso ao repositório
da edição desktop (e um token `GH_TOKEN` com permissão de release).

1. **Suba a versão** no `package.json` (ex.: `0.1.0` → `0.2.0`).
2. **Escreva as notas da versão** — elas são o que o cliente vê antes de
   aceitar. O texto do release no GitHub vira o campo "Novidades e
   mudanças" da janela de atualização. Seja específico: o que mudou, o
   que corrigiu, o que precisa de atenção.
3. **Gere o build e o instalador:**
   ```bash
   npm install
   npm run dist:win        # gera dist/Assistec System Setup <versão>.exe
   ```
   (Em Linux, o instalador `.exe` NSIS precisa do Wine; sem ele, use
   `npm run dist:win-dir`, que gera a pasta portátil `dist/win-unpacked/`.)
4. **Publique o release no GitHub** (o `electron-builder` já sabe o
   repositório pelo `publish` do `package.json`):
   ```bash
   GH_TOKEN=<seu-token> npx electron-builder --win --x64 --publish always
   ```
   Isso cria o release `v<versão>` com o instalador `.exe`, o arquivo
   `.blockmap` e o `latest.yml`. O `latest.yml` é o que o programa
   consulta — **não apague**.
5. Pronto: na próxima abertura, os programas instalados vão oferecer a
   atualização com as notas que você escreveu.

Regras de versão: mude só o `version` do `package.json`; o instalador e o
`latest.yml` passam a valer a partir do release publicado. Nunca publique
dois releases com a mesma versão. Para testar sem afetar os clientes,
publique como `draft` e só libere depois de testar a atualização num PC
de testes.

## Desenvolvimento

```bash
npm install
npm run db:setup            # cria dev.db (SQLite); o primeiro usuário é criado na tela de primeiro acesso
npm run dev                 # site em http://localhost:3001
npm run desktop:build       # build do Next + prepara o standalone
npx electron .              # abre o app desktop (usa .next/standalone)
npm run dist:win            # instalador Windows (.exe, NSIS)
npm run dist:win-dir        # pasta portátil Windows (sem instalador)
```

### O que mudou em relação à versão web

- `prisma/schema.prisma`: provider `postgresql` → `sqlite` (mesmos 19
  modelos e campos; nenhum recurso exclusivo de Postgres era usado).
- `src/lib/prisma.ts`: removido o adapter Neon; cliente Prisma puro com
  `DATABASE_URL` apontando para o arquivo `.db` local.
- Removidas as dependências `@neon/*` e `@prisma/adapter-neon`; removidos
  `neon.ts`, `netlify.toml` e `LEIA-NETLIFY.txt`.
- `next.config.ts`: `output: "standalone"` (servidor embutido no app).
- `prisma/seed.ts`: só garante as configurações iniciais; não cria usuário
  (o primeiro acesso é configurado na tela inicial do programa).
- `desktop/`: processo principal do Electron (`main.js`), `preload.js`,
  `init-db.cjs` (cria as tabelas na primeira execução) e `update.json`
  (config do feed de releases).
- `scripts/desktop-prepare.mjs`: copia `public/` e `.next/static` para o
  standalone, inclui o Prisma Client gerado e o `bcryptjs` completo (o
  trace do Next não os inclui sozinho) e gera `prisma/init.sql`.
- `src/components/update-check.tsx`: botão "Verificar atualizações" em
  Configurações (só aparece na versão desktop).
- `electron-updater` + `electron-log`: atualização automática via GitHub
  Releases, com notas da versão antes de baixar.

### Limites conhecidos

- O instalador NSIS (`.exe`) precisa de Wine quando gerado no Linux. Sem
  Wine, gere a pasta portátil (`dist:win-dir`) num PC Windows ou instale
  o Wine antes.
- A atualização automática só funciona depois que o repositório de
  releases existir no GitHub e `desktop/update.json` apontar para ele.
  O fluxo completo (publicar → abrir o app → receber a oferta) ainda não
  foi testado de ponta a ponta por falta de um release real.

## Nota de build (Linux): instalador NSIS sem Wine

O `npm run dist:win` neste Linux precisa de um ajuste, pois o electron-builder
26 executa o instalador provisório sob o Wine para gerar o desinstalador — e o
carregador Wine 32-bit não executa nesta VM (o sandbox mata o processo com
SIGSYS, "Bad system call"). O Wine 9.0 (wine64 + wine32) está instalado, mas
só o `wine64` funciona; o `wine` (32-bit) não.

Correção aplicada em `node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js`
(função `computeScriptAndSignUninstaller`): em vez de executar o instalador
sob o Wine, o desinstalador é extraído direto do binário com
`UninstallerReader.exec` (o mesmo mecanismo que o electron-builder já usa no
macOS), com fallback para o Wine se a extração falhar. O `makensis` usado é o
binário Linux nativo que já vem no pacote NSIS do electron-builder — Wine não
é necessário para compilar o instalador.

Atenção: o patch vive em `node_modules/` — um `npm install` limpo o apaga.
Para gerar o instalador novamente após reinstalar as dependências, reaplique
o patch antes de rodar `npm run dist:win`. Também é preciso espaço em /tmp
(o prefixo de teste do Wine ocupava 508 MB e travou o build uma vez); o build
usa `TMPDIR=$HOME/workspace/.tmp-build`.

## Por que a v0.1.1 não abria no Windows (corrigido em 2026-12-10)

O primeiro instalador v0.1.1 falhava ao abrir num PC Windows com
"init-db.cjs saiu com código 1". Eram dois problemas:

1. **Arquivos do servidor dentro do app.asar.** O `desktop/main.js`
   executa `init-db.cjs`, `seed.cjs` e `server.js` a partir de
   `app.asar.unpacked/.next/standalone/`, mas o electron-builder
   empacotava `.next/standalone/**/*` DENTRO do `app.asar`. O arquivo
   não existia no caminho esperado e o Electron saía com código 1.
   Correção: `"asarUnpack": [".next/standalone/**/*"]` no `build` do
   `package.json` — todo o standalone vai para `app.asar.unpacked`.
2. **Motor do Prisma só para Linux.** O `binaryTargets` do
   `prisma/schema.prisma` era `["native", "rhel-openssl-3.0.x"]`, então
   o cliente gerado só tinha o motor Linux (`.so.node`). No Windows o
   Prisma procura `query_engine-windows.dll.node` e não achava nada.
   Correção: incluir `"windows"` no `binaryTargets` e gerar o cliente
   de novo; o motor Windows (~21 MB) passa a ir junto no pacote.

Nota: nesta VM o download do motor Windows pelo `prisma generate`
falha (a conexão com o CDN do Prisma é resetada pelo proxy). Contorno
usado: baixar o motor direto com
`curl https://binaries.prisma.sh/all_commits/c2990dca591cba766e3b7ef5d9e8a84796e47ab7/windows/query_engine.dll.node.gz`
(extrair para `/tmp/query_engine.dll.node`) e gerar com
`PRISMA_QUERY_ENGINE_BINARY=/tmp/query_engine.dll.node PRISMA_QUERY_ENGINE_LIBRARY=/tmp/query_engine.dll.node npx prisma generate`.
O cliente gerado guarda o motor como `query_engine.dll.node`; o nome
que ele procura em runtime no Windows é outro — copie:
`cp node_modules/.prisma/client/query_engine.dll.node node_modules/.prisma/client/query_engine-windows.dll.node`
O `desktop:build` copia `node_modules/.prisma` para o standalone, então
basta o arquivo existir em `node_modules/.prisma/client/` antes do build.
