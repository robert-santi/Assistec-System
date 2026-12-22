-- Assistec-Nuvem (projeto Supabase separado dos dados das lojas) — Painel
-- do dono: o programa desktop espelha um snapshot resumido da loja (OS
-- abertas/recentes com cliente/total/saldo, resumo de caixa e estoque sem
-- custo) e o dono consulta pelo navegador entrando com a chave de licença.
--
-- Rodar UMA vez no projeto Assistec-Nuvem (SQL editor ou Management API
-- POST /v1/projects/<ref>/database/query) e publicar a Edge Function
-- `owner-panel` (supabase/functions/owner-panel/index.ts, verify_jwt =
-- false). O login também depende da action `panel_validate` na função
-- `license` do projeto Assistec-Licenças (ver a migration
-- 20261222-assistec-licencas-panel-validate.sql).
--
-- Desenho de segurança: nenhuma policy pública. anon/authenticated não
-- leem nem escrevem nada; só a Edge Function, com a chave secret, acessa
-- as tabelas. Escrita (sync) exige licença provada (assinatura Ed25519 +
-- ativação confirmada no servidor de licenças, mesmo padrão do
-- cloud-backup/tracking). Leitura (dashboard) exige sessão curta (12h)
-- assinada com HMAC no servidor, emitida no login após validar a chave
-- no servidor de licenças (assinatura + status, sem deviceHash). A chave
-- crua nunca é guardada: a loja é identificada pelo license_id (UUID da
-- chave v2) e o snapshot é sanitizado com whitelist antes de gravar —
-- sem foto, CPF/documento, IMEI/série, senha do aparelho, defeito ou
-- custo de produto.

create table if not exists public.owner_shops (
  license_id uuid primary key,
  shop_name text not null default '',
  shop_phone text not null default '',
  snapshot jsonb not null,
  synced_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.owner_shops enable row level security;

revoke all on public.owner_shops from anon, authenticated, public;

-- Rate limit do login do painel: contador por janela fixa. A chave do
-- contador é um hash (chave de licença normalizada + IP, ou só IP) — a
-- chave crua nunca é gravada.
create table if not exists public.owner_login_attempts (
  attempt_key text primary key,
  window_start timestamptz not null default now(),
  attempt_count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.owner_login_attempts enable row level security;

revoke all on public.owner_login_attempts from anon, authenticated, public;

-- Registra uma tentativa e devolve true se ainda está dentro do limite
-- da janela. SECURITY DEFINER porque a tabela não tem policies; só o
-- service_role (chave secret da Edge Function) pode executar.
create or replace function public.owner_login_rate_check(
  p_attempt_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  row_now public.owner_login_attempts%rowtype;
begin
  -- Limpeza oportunista de janelas velhas (barata: tabela pequena).
  delete from public.owner_login_attempts
   where window_start < now() - interval '1 day';

  insert into public.owner_login_attempts (attempt_key, window_start, attempt_count, updated_at)
  values (p_attempt_key, now(), 1, now())
  on conflict (attempt_key) do update
     set attempt_count = case
           when public.owner_login_attempts.window_start
                < now() - make_interval(secs => p_window_seconds)
           then 1
           else public.owner_login_attempts.attempt_count + 1
         end,
         window_start = case
           when public.owner_login_attempts.window_start
                < now() - make_interval(secs => p_window_seconds)
           then now()
           else public.owner_login_attempts.window_start
         end,
         updated_at = now()
  returning * into row_now;

  return row_now.attempt_count <= p_limit;
end;
$function$;

revoke all on function public.owner_login_rate_check(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.owner_login_rate_check(text, integer, integer)
  to service_role;
