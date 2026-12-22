-- Assistec-Licenças — suporte ao login do Painel do dono.
--
-- Rodar UMA vez no projeto Assistec-Licenças (SQL editor ou Management
-- API POST /v1/projects/<ref>/database/query) e republicar a Edge
-- Function `license` (supabase/functions/license/index.ts, verify_jwt =
-- false), que ganha a action `panel_validate`.
--
-- Diferente de validate_license, esta RPC NÃO amarra aparelho nenhum:
-- ela só confere se a chave existe, não está revogada e não venceu. É o
-- que o login do painel (dono no celular/navegador, sem o PC da loja)
-- precisa. A assinatura Ed25519 da chave é conferida na Edge Function
-- antes de chamar esta RPC, igual ao validate. Nenhuma ativação é
-- criada ou alterada aqui.

create or replace function public.panel_validate_license(p_key_hash text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  lic public.licenses%rowtype;
begin
  select * into lic from public.licenses
   where key_hash = p_key_hash;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'server_time', now());
  end if;
  if lic.status = 'revoked' then
    return jsonb_build_object('ok', false, 'reason', 'revoked', 'server_time', now());
  end if;
  if lic.expires_at is not null and lic.expires_at < current_date then
    return jsonb_build_object('ok', false, 'reason', 'expired',
      'expires_at', lic.expires_at, 'server_time', now());
  end if;
  return jsonb_build_object('ok', true, 'license_id', lic.id,
    'customer_name', lic.customer_name, 'plan', lic.plan,
    'expires_at', lic.expires_at, 'server_time', now());
end;
$function$;

revoke all on function public.panel_validate_license(text)
  from public, anon, authenticated;
grant execute on function public.panel_validate_license(text)
  to service_role;
