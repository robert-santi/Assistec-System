-- Assistec-Nuvem (projeto Supabase separado dos dados das lojas) — Fase A:
-- backup criptografado na nuvem.
--
-- Rodar UMA vez no projeto novo (SQL editor ou Management API
-- POST /v1/projects/<ref>/database/query), depois criar o bucket privado
-- `backups` (abaixo) e publicar a Edge Function `cloud-backup`
-- (supabase/functions/cloud-backup/index.ts, verify_jwt = false).
--
-- Desenho de segurança: nenhuma policy pública. anon/authenticated não
-- leem nem escrevem nada; só a Edge Function, com a chave secret, acessa
-- o bucket — e ela só libera a pasta da loja cuja licença foi provada
-- (assinatura Ed25519 + ativação confirmada no servidor de licenças).
-- Os arquivos sobem já criptografados pelo programa (AES-256-GCM).

-- Bucket privado de backups (um arquivo .db.enc por backup, em
-- <license_id>/assistec-backup-AAAAMMDD-HHMMSS.db.enc).
insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 209715200) -- 200 MB por arquivo
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

-- Sem policies em storage.objects para este bucket: com RLS ligada e
-- nenhuma policy, anon/authenticated não acessam; a chave secret
-- (service_role) ignora RLS e é usada só dentro da Edge Function.

-- Tabela de controle (metadados para suporte/auditoria; o arquivo em si
-- fica no Storage). RLS ligada, sem policies: só service_role acessa.
create table if not exists public.cloud_backups (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null,
  name text not null,
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (license_id, name)
);

alter table public.cloud_backups enable row level security;

revoke all on public.cloud_backups from anon, authenticated, public;
