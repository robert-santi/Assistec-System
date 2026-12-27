# Painel do administrador — Fase 1: ordem segura de deploy em pacote

Preparado em 27/12/2026 (Parte 3 do pacote). **Nada disto foi publicado**:
sem release, sem push, sem deploy Netlify e sem deploy de Edge Function.
Publicar só com aprovação do Robert, junto do restante do pacote
(Partes 1 e 2), para não queimar crédito de Netlify à toa.

## O que a Fase 1 entrega

- Login do dono com **email + senha próprios do painel** (criados no app,
  Configurações → Painel do administrador, só ADMIN) **ou** com a chave
  de ativação, como antes. Recuperação de senha pela chave, direto no
  painel, ou trocando no app.
- **Relatórios somente leitura** de 90 dias: vendas por período/forma de
  pagamento/vendedor com comissão estimada, OS por status/abertas/
  prontas/atrasadas/tempo médio, estoque (valor a preço de venda, baixo,
  giro e mais vendidos), financeiro (a receber, a pagar vencido e
  próximos 30 dias, próximas contas), com filtro Hoje/7/30/90 dias e
  indicador de última sincronização.
- Sessão curta (4h), **revogável** (logout, troca de senha e botão
  "Encerrar sessões do painel" no app), rate limit, erro de login
  genérico (não revela se o email existe) e trilha de auditoria.
- Só plano **Completo**. Papel nesta fase: só **dono**. Funcionário com
  acesso liberado pelo dono fica para a fase seguinte (a tabela já tem a
  coluna `role`, mas nenhum login de funcionário é aceito na Fase 1).
- Nada de editar/vender pelo painel (Fases 2–4 fora do escopo).

## Segurança (por que é seguro)

- A senha do painel é **nova e própria**: o app envia uma vez, por HTTPS,
  para a Edge Function, que guarda só o hash **PBKDF2-HMAC-SHA256 com
  600 mil iterações** e sal por conta. Senha/hash local de funcionário
  **nunca** sobe; a senha do painel nunca fica gravada no PC da loja nem
  em backup (localmente só o email cadastrado, em arquivo privado).
- Cadastro/troca exige **licença ativada + aparelho confirmado** no
  servidor de licenças (mesma prova do espelho) e ADMIN logado no app.
- Sessão opaca: o navegador guarda o token, o banco guarda só o SHA-256
  dele. Licença revogada/vencida derruba a sessão no próximo acesso.
- Espelho com whitelist no app e na Edge Function: sem foto, senha do
  aparelho, CPF, IMEI, defeito e **sem custo** (valor de estoque e
  comissão são sobre preço de venda). Isolamento por `license_id`
  testado com duas lojas fictícias (email e chave).
- Tabelas novas com **RLS ligada e nenhuma policy**; só a Edge Function
  com a chave secret acessa. Auditoria guarda email/IP só como hash.
- Sem migração no banco local: nenhum campo novo no SQLite, licença,
  dados e backup preservados na atualização por cima.

## Ordem de deploy (nesta sequência, no mesmo pacote)

1. **SQL no Assistec-Nuvem** — rodar
   `supabase/migrations/20261227-assistec-nuvem-painel-fase1.sql`
   (tabelas `owner_accounts`, `owner_sessions`, `owner_audit_log`).
   Aditivo: o painel atual continua funcionando antes e depois.
2. **Edge Function `owner-panel`** — publicar
   `supabase/functions/owner-panel/index.ts` no projeto Assistec-Nuvem,
   com `verify_jwt = false` (igual às outras funções). Sessões antigas
   (HMAC) continuam valendo até expirar (máx. 4h); logins novos já
   nascem revogáveis. App antigo continua sincronizando (snapshot sem
   `reports` é aceito; a página mostra aviso para atualizar o programa).
3. **Página do painel no Netlify** — publicar `owner-panel-page/` no site
   atual do painel (painel.assistecsystem.com.br), no mesmo pacote das
   outras páginas (landing/acompanhar) para gastar um deploy só.
4. **Release do app** — publicar a versão nova (Windows + Linux na mesma
   release, como sempre) com o espelho de relatórios e o cadastro da
   conta do dono em Configurações. Lojas no Essencial não sincronizam
   nem cadastram conta (recusa no app e no servidor).

Se algo falhar no meio: parar na etapa que falhou. SQL e Edge novos não
quebram a página antiga nem o app antigo; página nova com Edge antiga
mostra erro genérico no login por email, mas o login por chave continua
— por isso a ordem acima (SQL → Edge → página → app) é a segura.

## Conferência depois do deploy (com loja de teste)

1. Atualizar o app de teste, abrir e aguardar a sincronização.
2. Configurações → Painel do administrador: criar email/senha do dono.
3. No celular, entrar em painel.assistecsystem.com.br por email e
   conferir relatórios/filtros e o "atualizado às".
4. Sair, entrar pela chave, conferir que é a mesma loja.
5. Trocar a senha no app e confirmar que a sessão aberta no celular cai.
6. Esqueci a senha → recuperar pela chave e entrar com a senha nova.
7. Loja Essencial de teste: painel recusado no app e na página.

## Testes já rodados localmente (sem publicar)

- `npm run test:owner-panel` — relatórios com somas conferidas, Edge com
  nuvem falsa: isolamento A×B por email e chave, Essencial recusado,
  login errado genérico, rate limit 429, sessão expirada/revogada/
  logout, recuperação pela chave, licença revogada, auditoria sem
  segredo e espelho sem senha/hash/foto/CPF/IMEI/defeito/custo.
- `npm run verify` (checks de regressão + `tsc --noEmit`) e
  `npm run smoke` do standalone — ver relatório da Parte 3.
- Capturas da página (login email/chave, relatórios, financeiro) com
  dados fictícios em
  `~/workspace/assistec-pacote-2026-12-27/capturas-parte3/`.

O que só o deploy + PC real provam: PBKDF2 e rate limit no Supabase de
verdade, login no celular com a loja real sincronizada e o tempo de
resposta do login por email na rede da loja.
