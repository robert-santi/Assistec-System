-- Assistec-Nuvem (projeto Supabase separado dos dados das lojas) — Fase B:
-- Acompanhar OS (link público acompanhar.assistecsystem.com.br/os/<token>).
--
-- Rodar UMA vez no projeto Assistec-Nuvem (SQL editor ou Management API
-- POST /v1/projects/<ref>/database/query) e publicar a Edge Function
-- `tracking` (supabase/functions/tracking/index.ts, verify_jwt = false).
--
-- Desenho de segurança: nenhuma policy pública. anon/authenticated não
-- leem nem escrevem nada; só a Edge Function, com a chave secret, acessa
-- a tabela. Escrita exige licença provada (assinatura Ed25519 + ativação
-- confirmada no servidor de licenças, mesmo padrão do cloud-backup);
-- leitura pública é só pelo token aleatório da OS (24 caracteres
-- base64url, 144 bits), que funciona como senha do link.
--
-- O payload guardado é MÍNIMO de propósito: código da OS, status,
-- aparelho (marca/modelo), nome e telefone da loja, previsão e data da
-- última atualização. Sem preço, sem nome/telefone/CPF do cliente, sem
-- defeito, sem IMEI/série e sem foto (foto de OS nunca sobe — decisão do
-- Robert, 2026-12-20). A função sanitiza o payload com whitelist antes
-- de gravar, então nem um programa adulterado consegue subir dado extra.

create table if not exists public.tracking_orders (
  token text primary key,
  license_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.tracking_orders enable row level security;

revoke all on public.tracking_orders from anon, authenticated, public;

-- Consulta/limpeza por loja (suporte e remoção em lote).
create index if not exists tracking_orders_license_id_idx
  on public.tracking_orders (license_id);
