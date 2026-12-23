-- Assistec-Nuvem — rate limit das Edge Functions tracking, cloud-backup
-- e owner-panel (sync/dashboard) — check-up de segurança 2026-12-23.
--
-- Rodar UMA vez no projeto Assistec-Nuvem (SQL editor ou Management API
-- POST /v1/projects/<ref>/database/query) ANTES de republicar as Edge
-- Functions. Elas passam a chamar edge_rate_check; sem esta migration
-- recusam as chamadas (fail-closed) em vez de liberar sem limite. O login
-- do painel continua no owner_login_rate_check que já existia.
--
-- Desenho: contador por janela fixa. A chave do contador nunca guarda
-- segredo: é hash de IP ou o license_id da loja. Tabela com RLS ligada e
-- nenhuma policy; só o service_role (chave secret das Edge Functions)
-- executa a RPC.

create table if not exists public.edge_rate_limits (
  rate_key text primary key,
  window_start timestamptz not null default now(),
  hit_count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.edge_rate_limits enable row level security;

revoke all on public.edge_rate_limits from anon, authenticated, public;

-- Registra um acesso e devolve true se ainda está dentro do limite da
-- janela. SECURITY DEFINER porque a tabela não tem policies.
create or replace function public.edge_rate_check(
  p_rate_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  row_now public.edge_rate_limits%rowtype;
begin
  -- Limpeza oportunista de janelas velhas (barata: tabela pequena).
  delete from public.edge_rate_limits
   where window_start < now() - interval '2 days';

  insert into public.edge_rate_limits (rate_key, window_start, hit_count, updated_at)
  values (p_rate_key, now(), 1, now())
  on conflict (rate_key) do update
     set hit_count = case
           when public.edge_rate_limits.window_start
                < now() - make_interval(secs => p_window_seconds)
           then 1
           else public.edge_rate_limits.hit_count + 1
         end,
         window_start = case
           when public.edge_rate_limits.window_start
                < now() - make_interval(secs => p_window_seconds)
           then now()
           else public.edge_rate_limits.window_start
         end,
         updated_at = now()
  returning * into row_now;

  return row_now.hit_count <= p_limit;
end;
$function$;

revoke all on function public.edge_rate_check(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.edge_rate_check(text, integer, integer)
  to service_role;
