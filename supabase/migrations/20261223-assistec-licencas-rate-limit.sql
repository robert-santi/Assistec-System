-- Assistec-Licenças — rate limit das Edge Functions + status da licença
-- para o painel do administrador (check-up de segurança 2026-12-23).
--
-- Rodar UMA vez no projeto Assistec-Licenças (SQL editor ou Management
-- API POST /v1/projects/<ref>/database/query) ANTES de republicar a Edge
-- Function `license`. A função passa a chamar edge_rate_check em
-- trial/validate/panel_validate/panel_status; sem esta migration ela
-- recusa as chamadas (fail-closed) em vez de liberar sem limite.
--
-- Desenho: contador por janela fixa, igual ao owner_login_rate_check do
-- Assistec-Nuvem. A chave do contador nunca guarda segredo: é hash de IP,
-- hash do aparelho, hash da chave de licença ou o license_id. Tabela com
-- RLS ligada e nenhuma policy; só o service_role (chave secret da Edge
-- Function) executa a RPC.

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

-- Status mínimo da licença pelo id, para o dashboard do painel do
-- administrador reconferir a cada abertura/atualização: licença revogada
-- ou vencida derruba a sessão já emitida, sem esperar o TTL. Devolve só
-- ok/reason (sem nome do cliente, plano ou validade). Quem chama é a Edge
-- Function owner-panel (servidor a servidor); o license_id é um UUID não
-- enumerável e já viaja no payload da sessão do painel.
create or replace function public.panel_license_status(p_license_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  lic public.licenses%rowtype;
begin
  select * into lic from public.licenses
   where id = p_license_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if lic.status = 'revoked' then
    return jsonb_build_object('ok', false, 'reason', 'revoked');
  end if;
  if lic.expires_at is not null and lic.expires_at < current_date then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.panel_license_status(uuid)
  from public, anon, authenticated;
grant execute on function public.panel_license_status(uuid)
  to service_role;
