# Painel do administrador — página (PWA)

Página única e genérica onde o administrador da loja entra com a **chave de
licença** e vê, do celular ou do computador: ordens de serviço (com
filtro por status e busca), caixa (vendas/recebido de hoje, 7/30 dias,
por forma de pagamento, vendas e movimentações recentes) e estoque
(total, estoque baixo em destaque e busca). HTML/CSS/JS estático, sem
build, instalável como app (PWA: `manifest.json` + `sw.js`).

Ela chama `POST` na Edge Function `owner-panel` do projeto Supabase
**Assistec-Nuvem**:

- `{action:"login", licenseKey}` → `{ok, session, expiresAt, shopName}`
  (a chave de licença **não** fica salva no aparelho; só a sessão, com
  expiração, e o botão **Sair** apaga).
- `{action:"dashboard", session}` → loja, `syncedAt`, OS, caixa e
  estoque. A página atualiza sozinha a cada 60s e no botão **Atualizar**.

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

Depois disso, nada mais é manual: cada loja entra com a própria chave e
vê só os próprios dados. No celular, o navegador oferece **Instalar o
painel** (ou "Adicionar à tela inicial") para virar app.
