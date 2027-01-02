# Assistec System — Desktop (Windows, offline)

Sistema de Gestão Completa para sua Empresa: ordens de serviço, clientes,
equipamentos, estoque, caixa, financeiro, orçamentos, notas, fornecedores,
follow-up e PDFs.

O banco de dados é **local** (SQLite no próprio PC) — os dados ficam com
quem instalou, sem internet e sem servidor externo.

## Instalar

1. Baixe o instalador na página de
   [Releases](https://github.com/robert-santi/Assistec-System/releases).
2. Rode `Assistec System Setup <versão>.exe`.
3. Na primeira abertura, crie o usuário administrador (nome, e-mail e
   senha). Não existe login padrão.

Para backup, copie o arquivo `%APPDATA%\Assistec System\assistec.db`
com o programa fechado.

> **Banco de dados em nuvem: em breve.**

## Desenvolvimento

```bash
npm install
npm run db:setup        # cria dev.db (SQLite)
npm run dev             # site em http://localhost:3001
npm run desktop:build   # build do Next + prepara o standalone
npx electron .          # abre o app desktop
npm run dist:win        # instalador Windows (.exe, NSIS)
```

Detalhes do desktop, publicação de versões e atualização automática:
[README-DESKTOP.md](README-DESKTOP.md).
