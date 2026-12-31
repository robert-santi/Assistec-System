-- Assistec-Nuvem — App Assistec System, Fases B+C+D (31/12/2026):
-- fila de comandos do celular para o PC da loja, venda pelo celular,
-- contas de funcionário com permissões e inscrição de push.
--
-- O dono, no App Assistec System (celular), pede ações simples —
-- cadastrar cliente, abrir OS, mudar status de OS, anotar na OS — e o
-- pedido entra nesta fila como 'pending' (inclusive venda: create_sale,
-- Fase C — o PC aplica no caixa aberto com baixa de estoque; caixa
-- fechado ou estoque insuficiente volta como recusa com motivo). O programa da loja (PC, que é
-- a fonte da verdade) puxa os pendentes ao abrir e a cada 2 minutos,
-- aplica no banco local com as mesmas regras do balcão e confirma aqui
-- ('applied') ou recusa com motivo claro ('rejected', ex.: a OS já
-- mudou de status no PC). Nada é aplicado direto na nuvem: se o PC
-- estiver desligado, o comando espera na fila ("aguardando o PC da
-- loja" no app).
--
-- Rodar UMA vez no projeto Assistec-Nuvem ANTES de republicar a Edge
-- Function `owner-panel`. Migração aditiva: nenhuma tabela/coluna
-- existente é alterada; lojas sem o app não são afetadas.
--
-- Desenho de segurança (mesmo padrão do resto da nuvem):
-- - RLS ligada e NENHUMA policy: anon/authenticated não leem nem
--   escrevem; só a Edge Function, com a chave secret, acessa.
-- - Criar comando exige sessão do app: dono pode tudo; funcionário
--   (Fase D) só o que a permissão dele libera (os/clientes/estoque/
--   vendas/financeiro), e o dashboard dele já vem filtrado no servidor.
--   Conta de funcionário é criada pelo dono no PC da loja (ADMIN local)
--   com email/senha PRÓPRIOS do app — a senha/hash local de funcionário
--   nunca sobe. Puxar/confirmar
--   exige a chave de licença ativa NESTE aparelho (plano Completo),
--   igual ao sync do espelho.
-- - payload é sanitizado por whitelist estrita na Edge Function antes
--   de gravar: senha do aparelho, foto, CPF/documento, IMEI/série e
--   custo NUNCA entram num comando — campo fora da whitelist é
--   descartado, não gravado.
-- - Idempotência: unique (license_id, client_id) — o app gera o
--   client_id; reenviar o mesmo comando (rede caiu, tocou duas vezes)
--   devolve o comando que já existe em vez de duplicar.
-- - result guarda só o retorno mínimo para o app conferir (ids e
--   código da OS); reason guarda o motivo da recusa em linguagem de
--   gente. Sem segredo nos dois.

create table if not exists public.owner_commands (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null,
  -- Id gerado pelo app para este pedido (idempotência por loja).
  client_id text not null,
  type text not null
    check (type in (
      'create_customer',
      'create_order',
      'update_order_status',
      'add_order_note',
      'create_sale'
    )),
  -- Payload já sanitizado pela whitelist da Edge Function.
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'applied', 'rejected')),
  -- Motivo da recusa (pt-BR, para o dono ler no app); null se aplicado.
  reason text,
  -- Retorno mínimo da aplicação no PC (ex.: {osId, osCode}).
  result jsonb,
  -- Quem pediu: email da conta do app, ou 'dono' (login por chave).
  -- Funcionário só lista os comandos dele; dono vê todos.
  created_by text not null default 'dono',
  created_at timestamptz not null default now(),
  -- Quando o PC processou (aplicou ou recusou); null enquanto pendente.
  applied_at timestamptz,
  unique (license_id, client_id)
);

-- Fila do PC: pendentes da loja, mais antigos primeiro. A mesma
-- leitura serve para o app listar os últimos comandos da loja.
create index if not exists owner_commands_queue_idx
  on public.owner_commands (license_id, status, created_at);

alter table public.owner_commands enable row level security;
revoke all on public.owner_commands from anon, authenticated, public;

-- Limpeza oportunista (rodar de tempos em tempos no SQL editor; não é
-- obrigatória para funcionar): comandos já processados há mais de
-- 180 dias. Pendente nunca é apagado por esta limpeza.
-- delete from public.owner_commands
--  where status in ('applied', 'rejected')
--    and applied_at < now() - interval '180 days';

-- ---- Fase D: funcionários no app -------------------------------------------
-- Até a Fase 1 era UMA conta por loja (PK = license_id, só dono). Agora
-- a loja pode ter o dono + funcionários, cada um com email/senha
-- próprios do app e permissões. Migração cuidadosa: adiciona id,
-- preenche, troca a PK e cria a unicidade (license_id, email). Rodar
-- uma vez; os blocos `do $$` toleram reexecução parcial.
alter table public.owner_accounts
  add column if not exists id uuid default gen_random_uuid();
update public.owner_accounts set id = gen_random_uuid() where id is null;
alter table public.owner_accounts alter column id set not null;
alter table public.owner_accounts
  add column if not exists permissions jsonb not null default '{}'::jsonb;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'owner_accounts_pkey'
      and conrelid = 'public.owner_accounts'::regclass
      and pg_get_constraintdef(oid) like '%license_id%'
  ) then
    alter table public.owner_accounts drop constraint owner_accounts_pkey;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'owner_accounts_pkey'
      and conrelid = 'public.owner_accounts'::regclass
  ) then
    alter table public.owner_accounts
      add constraint owner_accounts_pkey primary key (id);
  end if;
end $$;

create unique index if not exists owner_accounts_license_email_idx
  on public.owner_accounts (license_id, email);

-- Sessão passa a saber DE QUAL conta é (email), para aplicar papel e
-- permissões frescos a cada chamada e derrubar só as sessões daquela
-- conta ao trocar a senha dela. Sessão antiga (sem email) é do dono.
alter table public.owner_sessions
  add column if not exists account_email text;

-- ---- Fase D: push (Web Push) -------------------------------------------------
-- Inscrição de notificação do aparelho do dono/funcionário (endpoint +
-- chaves públicas do navegador). O envio usa VAPID: o par de chaves
-- vive SÓ nos secrets da Edge Function (VAPID_PUBLIC_KEY,
-- VAPID_PRIVATE_KEY, VAPID_SUBJECT) — a privada nunca vai para o repo,
-- para a página nem para esta tabela. Sem os secrets, a inscrição fica
-- guardada e nenhum push é enviado (o app continua funcionando).
create table if not exists public.owner_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null,
  -- Conta dona da inscrição (email), ou 'dono' no login por chave.
  account_email text not null default 'dono',
  endpoint text not null,
  -- { p256dh, auth } públicos do navegador (base64url).
  keys jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (license_id, endpoint)
);

create index if not exists owner_push_subscriptions_license_idx
  on public.owner_push_subscriptions (license_id);

alter table public.owner_push_subscriptions enable row level security;
revoke all on public.owner_push_subscriptions from anon, authenticated, public;
