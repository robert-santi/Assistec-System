# App Assistec System — página (PWA)

Página única e genérica onde o dono da loja entra com **email e senha
próprios do app** (criados no programa, em Configurações) **ou** com a
**chave de licença**, e usa, do celular ou do computador, as 11 telas do
App Assistec System (plano Completo): início, ordens de serviço (lista,
detalhe e nova OS), caixa/vender, clientes, estoque, financeiro,
relatórios (hoje/7/30/90 dias) e mais. HTML/CSS/JS estático, sem build
e sem CDN, instalável como app (PWA: `manifest.json` + `sw.js`, cache
`assistec-app-v6`).

**Leitura + alterações pela fila de comandos.** O espelho do PC alimenta
a leitura (OS, caixa, estoque, financeiro e relatórios; senha do
aparelho, foto, IMEI, defeito e custo não sobem — por isso não há lucro
na tela). Alterações pelo celular — nova OS, novo cliente, mudança de
status, observação interna e venda (carrinho, desconto, pagamento único
ou múltiplo) — viram comandos na fila com o selo **“aguardando o PC da
loja”**; o PC aplica na ordem quando sincronizar (estoque só baixa na
aplicação) e devolve aplicado ou recusado com o motivo. O PC continua
sendo a fonte da verdade; nada é mostrado como feito antes de aplicar.

Ela chama `POST` na Edge Function `owner-panel` do projeto Supabase
**Assistec-Nuvem**:

- `{action:"login_email", email, password}` ou
  `{action:"login", licenseKey}` → `{ok, session, expiresAt, shopName}`
  (senha/chave **não** ficam salvas no aparelho; só o token de sessão
  opaco e revogável em `localStorage`, válido por 30 dias sem uso e
  renovado a cada uso — o app abre já logado. **Sair**/**Trocar de
  conta** em Mais apaga o token do aparelho e revoga no servidor;
  `dashboard` devolve `sessionExpiresAt` com o prazo renovado).
  Erro de login é genérico. A resposta pode trazer `role`
  (`owner`/`employee`) e `permissions` — funcionário sem permissão não
  vê financeiro/relatórios (e valores, se `permissions.values` for
  `false`).
- `{action:"account_reset_with_key", licenseKey, email, password}` →
  recuperação de senha pela chave, derrubando as sessões abertas.
- `{action:"dashboard", session}` → loja, `syncedAt`, relatórios, OS,
  caixa, financeiro e estoque. A página atualiza sozinha a cada 60s e
  no botão **Atualizar agora** (tela Mais).
- `{action:"command_create", session, command:{clientId, type, payload,
  baseUpdatedAt?}}` → enfileira uma alteração. Tipos: `create_order`
  (cliente existente ou novo, marca/modelo, defeito informado, valor e
  previsão opcionais — senha do aparelho nunca), `create_customer`
  (nome + telefone), `update_order_status` e `add_order_note`
  (`orderId`, `orderCode`, com `baseUpdatedAt` da OS pra detectar
  conflito) e `create_sale` (`items[{productId,description,qty,
  unitPrice}]`, `discount`, `payments[{method,amount}]`).
- `{action:"command_list", session}` → comandos recentes com status
  `pending`/`applied`/`rejected` + motivo, exibidos em Mais e nas telas.
  Enquanto a função não tiver essas actions (pacote não publicado), a
  página avisa que salvar pelo celular entra na publicação — sem fingir
  que salvou — e a leitura segue normal.

Notificações: com permissão concedida, mudança de status de comando
(com o app aberto) avisa via Notification API / service worker. Push
com o app fechado exige servidor de push (VAPID): a constante
`VAPID_PUBLIC_KEY` no `index.html` está vazia (inscrição desativada,
com aviso honesto na tela); preenchida, a página inscreve o aparelho
via PushManager e manda a inscrição em `{action:"push_subscribe"}`.

Quem alimenta os dados é o programa desktop, automaticamente. Se a loja
ainda não sincronizou, o login responde `not_synced` e a página orienta
o dono a abrir o Assistec atualizado no PC da loja com a licença
ativada. A sincronização é mostrada pela idade do `syncedAt` — a página
nunca afirma que o PC está ligado.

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
e vê só os próprios dados.

## Instalar como app (PWA — iPhone e Android)

O App é um PWA completo: manifest (`Assistec System`, ícones 192/512 +
maskable), metas Apple, splash do iPhone, service worker com cache da
casca e áreas seguras (notch/indicador de início). A própria página
mostra a instrução discreta no login e em **Mais → Instalar no celular**
(some quando já está instalado).

- **iPhone (Safari):** abrir `painel.assistecsystem.com.br` → tocar em
  **Compartilhar** (quadrado com seta) → **Adicionar à Tela de Início**
  → **Adicionar**. Abre em tela cheia, sem barra do Safari, com ícone e
  splash do Assistec.
- **Android (Chrome):** tocar em **Instalar o app no celular** na página
  (ou menu ⋮ → **Instalar app / Adicionar à tela inicial**).

**Push no iPhone — limite honesto:** aviso com o app fechado só funciona
com o Assistec **instalado na tela de início** e **iOS 16.4 ou mais novo**,
ativando as notificações de dentro do app instalado. Pelo Safari aberto
(sem instalar), push não chega. A inscrição VAPID já está preparada na
página e no service worker; depende do servidor de push configurado.
