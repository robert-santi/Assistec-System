# Acompanhar OS — página pública (v2, 27/12/2026)

Página única e genérica que o cliente abre pelo link privado
`https://acompanhar.assistecsystem.com.br/os/<token>`. HTML/CSS/JS
estático, sem build e sem CDN. Ela lê o token da URL, chama
`POST {action:"get", token}` na Edge Function `tracking` do projeto
Supabase **Assistec-Nuvem** e mostra o payload v2: loja
(nome/logo/telefone/endereço/horário com "aberta agora"), código da
OS, saudação com o primeiro nome, título do status em linguagem
simples, as 8 etapas (Aberta → Pronta), cartão Aparelho
(modelo/tipo/cor/IMEI mascarado/acessórios/previsão) e cartão
Serviço (defeito informado), com botão verde de WhatsApp da loja.

**Nunca aparece:** preço, senha do aparelho, foto, CPF/CNPJ nem
telefone/email do cliente — a whitelist fica em
`src/lib/tracking-payload.ts` e é repetida na sanitização da Edge
Function, com travas no `npm run verify`.

## Regras do link

- O token aleatório é a senha do link. **Código da OS não consulta**
  (nem com link válido de outra OS): o código é sequencial e abriria
  o reparo dos outros clientes da mesma loja. A consulta aceita colar
  o link inteiro (`/os/<token>` ou `?token=<token>`) ou só o token;
  "Consultar outro link" volta para essa tela.
- **Expiração:** 90 dias após a entrega ou o cancelamento. Depois
  disso a função responde 410, apaga a linha do espelho e a página
  explica que o link venceu.
- Plano: acompanhar OS é recurso do **Completo** (app e servidor
  recusam chave Essencial; apagar continua liberado).
- Transição: página nova lê payload antigo (campos novos opcionais)
  e página antiga lê payload novo (ignora o que não conhece), então
  o deploy em pacote não quebra link já enviado.

Quem alimenta os dados é o programa desktop
(`src/lib/tracking-sync.ts`), automaticamente, na criação da OS, na
mudança de status e no lote ao abrir o programa (OS abertas +
entregues/canceladas dentro dos 90 dias). A loja não cria link nem
mexe em hospedagem.

## Deploy (pacote, custo zero — NÃO fazer isolado)

Deploy só junto do pacote aprovado: Edge Function `tracking`
atualizada no Supabase Assistec-Nuvem + esta pasta no site Netlify
existente (`acompanhar-assistec.netlify.app` /
`acompanhar.assistecsystem.com.br`), sem comando de build,
publish = `.` (`netlify.toml`/`_redirects` já prontos:
`/os/* → /index.html 200`). Ordem segura: função primeiro, página
depois, app por último — qualquer ordem funciona pela
compatibilidade acima, mas essa evita campo novo sem servidor.
