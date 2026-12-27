# Painel do administrador — página (PWA)

Página única e genérica onde o dono da loja entra com **email e senha
próprios do painel** (criados no app, Configurações → Painel do
administrador) **ou** com a **chave de licença**, e vê, do celular ou do
computador, somente leitura: relatórios de hoje/7/30/90 dias (vendas,
recebido por forma de pagamento, comissão estimada por vendedor, OS e
tempo médio), ordens de serviço (filtro por status e busca), caixa,
financeiro (a receber/pagar) e estoque (valor a preço de venda, baixo,
mais vendidos e busca). HTML/CSS/JS estático, sem build e sem CDN,
instalável como app (PWA: `manifest.json` + `sw.js`). Fase 1 do painel
vivo (27/12/2026); ordem de deploy em `../PAINEL-FASE1-DEPLOY.md`.

Ela chama `POST` na Edge Function `owner-panel` do projeto Supabase
**Assistec-Nuvem**:

- `{action:"login_email", email, password}` ou
  `{action:"login", licenseKey}` → `{ok, session, expiresAt, shopName}`
  (senha/chave **não** ficam salvas no aparelho; só a sessão de 4h, e o
  botão **Sair** revoga a sessão no servidor). Erro de login é genérico.
- `{action:"account_reset_with_key", licenseKey, email, password}` →
  recuperação de senha pela chave, derrubando as sessões abertas.
- `{action:"dashboard", session}` → loja, `syncedAt`, relatórios, OS,
  caixa, financeiro e estoque. A página atualiza sozinha a cada 60s e
  no botão **Atualizar**.

Quem alimenta os dados é o programa desktop, automaticamente. Se a loja
ainda não sincronizou, o login responde `not_synced` e a página orienta
o administrador a abrir o Assistec atualizado no PC da loja com a licença ativada.

## Deploy (uma vez só, custo zero)

1. Criar um site no Netlify (plano grátis) a partir desta pasta
   (`owner-panel-page/`), sem comando de build, publish = `.`
   (o `netlify.toml` e o `_redirects` já estão prontos).
2. No Netlify, adicionar o domínio personalizado escolhido ao site
   (ex.: `painel.assistecsystem.com.br`).
3. Na KingHost, na zona DNS de `assistecsystem.com.br`, criar **só**
   este registro (não trocar nameservers, para não quebrar o email
   `contato@assistecsystem.com.br`):

   | Tipo  | Nome     | Valor                |
   |-------|----------|----------------------|
   | CNAME | `painel` | `<site>.netlify.app` |

   (`<site>` é o nome que o Netlify der ao site no deploy.)
4. Aguardar o Netlify emitir o SSL do subdomínio (automático) e testar
   entrando com uma chave de licença real, com o programa da loja
   aberto e sincronizado.

Depois disso, nada mais é manual: cada loja entra com o próprio acesso
e vê só os próprios dados. No celular, o navegador oferece **Instalar o
painel** (ou "Adicionar à tela inicial") para virar app.
