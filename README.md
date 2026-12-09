# Assistec System — CRM

CRM da [Assistec System](https://assistecsystem.netlify.app): logo, azul `#2b8fff`, fundo `#06080f` e fonte Poppins.

## Local

```bash
cd assistec-system
npm install
npm run db:setup
npm run dev
```

Abra [http://localhost:3001](http://localhost:3001)

O primeiro acesso é o e-mail/senha do administrador cadastrado no banco. Não há login de demonstração.

## Deploy na Netlify

O CRM usa banco de dados. Na Netlify **não dá para usar o SQLite local** (o arquivo some entre as funções). Use um **Postgres grátis** (Neon ou Supabase).

### 1. Banco (Neon — 2 minutos)

1. Crie conta em [neon.tech](https://neon.tech)
2. New Project → copie a connection string (`postgresql://...`)

### 2. Site na Netlify

1. [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import from Git** (ou **Deploy manually** da pasta `assistec-system`)
2. Base directory: `assistec-system` (se o repositório for a pasta `cRM`)
3. Build command: `npm run build:netlify` (já está no `netlify.toml`)
4. Em **Site configuration → Environment variables** adicione:

| Variável | Valor |
|---|---|
| `DATABASE_URL` | a URL do Neon (`postgresql://...?sslmode=require`) |
| `AUTH_SECRET` | uma frase longa aleatória (ex.: 32+ caracteres) |

5. Deploy

No primeiro build o Prisma cria as tabelas. Deploys seguintes **não apagam** os dados.
