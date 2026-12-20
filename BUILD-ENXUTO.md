# Build enxuto (memória limitada)

O `next build` morria por OOM em "Creating an optimized production build"
mesmo com RAM livre na máquina — o limite é da célula do ambiente
(6 GB compartilhados), não da máquina.

## Causa raiz encontrada (2026-12-20)

A pasta `dist/` (instaladores antigos, 2,3 GB) **não estava no
`.gitignore`**, e o Tailwind v4 varre o projeto inteiro procurando
classes respeitando o `.gitignore`. O subprocesso do PostCSS tentava
ler os binários de `dist/` e era morto (SIGKILL). O mesmo vazamento
fazia o tracing do standalone arrastar `dist/` para dentro do pacote
(standalone de 2,0 GB em vez de 216 MB).

Correções aplicadas, sem mudar comportamento do app:

- `.gitignore`: `/dist/` adicionado.
- `src/app/globals.css`: `@source "../";` limita a varredura ao `src/`.
- `next.config.ts`: `outputFileTracingExcludes` para `./dist/**` e
  `./.git/**`; `productionBrowserSourceMaps: false`;
  `experimental.cpus: 1`, `workerThreads: false`,
  `webpackMemoryOptimizations: true`, `parallelServerCompiles: false`,
  `parallelServerBuildTraces: false`, `serverSourceMaps: false`.

## Receita que funciona

```sh
cd ~/workspace/repos/assistec-system-desktop
TMPDIR=$HOME/workspace/.tmp-build NODE_OPTIONS=--max-old-space-size=1536 npx next build
node scripts/desktop-prepare.mjs
TMPDIR=$HOME/workspace/.tmp-build npm run dist:win
```

- **Turbopack (padrão) consome menos que webpack** neste projeto:
  webpack com a mesma config ainda estourou; Turbopack passou em ~22 s
  com pico de ~4,2 GB na máquina inteira.
- `--max-old-space-size=1536` foi o valor calibrado: teto suficiente
  para o GC não matar o processo e baixo o bastante para não estourar
  o limite da célula junto com os subprocessos.
- Não apagar instaladores antigos de `dist/` continua sendo boa
  higiene, mas com as correções acima eles não afetam mais o build.
