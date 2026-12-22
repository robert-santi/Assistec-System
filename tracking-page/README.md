# Acompanhar OS — página pública (Fase B)

Página única e genérica que o cliente abre pelo link
`https://acompanhar.assistecsystem.com.br/os/<token>`. HTML/CSS/JS
estático, sem build. Ela lê o token da URL, chama
`POST {action:"get", token}` na Edge Function `tracking` do projeto
Supabase **Assistec-Nuvem** e mostra só dados mínimos: loja, código da
OS, aparelho, status (linha do tempo), previsão e telefone/WhatsApp da
loja. Sem preço, sem dados do cliente, sem defeito, sem foto.

Quem alimenta os dados é o programa desktop
(`src/lib/tracking-sync.ts`), automaticamente, na criação da OS, na
mudança de status e no lote ao abrir o programa. A loja não cria link
nem mexe em hospedagem; o botão **Acompanhar OS** no detalhe da OS já
mostra o link pronto para copiar/enviar no WhatsApp.

## Deploy (uma vez só, custo zero)

1. Criar um site no Netlify (plano grátis) a partir desta pasta
   (`tracking-page/`), sem comando de build, publish = `.`
   (o `netlify.toml` e o `_redirects` já estão prontos:
   `/os/* → /index.html 200`).
2. No Netlify, adicionar o domínio personalizado
   `acompanhar.assistecsystem.com.br` ao site.
3. Na KingHost, na zona DNS de `assistecsystem.com.br`, criar **só**
   este registro (não trocar nameservers, para não quebrar o email
   `contato@assistecsystem.com.br`):

   | Tipo  | Nome        | Valor                     |
   |-------|-------------|---------------------------|
   | CNAME | `acompanhar` | `<site>.netlify.app`     |

   (`<site>` é o nome que o Netlify der ao site no deploy, ex.:
   `assistec-acompanhar.netlify.app`.)
4. Aguardar o Netlify emitir o SSL do subdomínio (automático) e testar
   um link real gerado pelo programa.

Depois disso, nada mais é manual: OS novas e mudanças de status
aparecem no link sozinhas.
