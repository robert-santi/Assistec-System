-- Assistec-Nuvem — Painel do administrador Fase 1 (27/12/2026):
-- login do dono com email/senha próprios do painel (ou chave de
-- ativação, como antes), sessões curtas revogáveis, trilha de auditoria
-- e relatórios somente leitura no espelho (o relatório vai dentro do
-- snapshot jsonb de owner_shops, sem tabela nova).
--
-- Rodar UMA vez no projeto Assistec-Nuvem ANTES de republicar a Edge
-- Function `owner-panel` (ver PAINEL-FASE1-DEPLOY.md na raiz do repo).
-- Migração aditiva: nenhuma tabela/coluna existente é alterada; lojas
-- que só usam a chave continuam entrando sem criar conta.
--
-- Desenho de segurança (mesmo padrão do resto da nuvem):
-- - RLS ligada e NENHUMA policy: anon/authenticated não leem nem
--   escrevem; só a Edge Function, com a chave secret, acessa.
-- - Senha do painel guardada só como hash PBKDF2-HMAC-SHA256 (600 mil
--   iterações, sal por conta). A senha/hash local de funcionário NUNCA
--   sobe para cá; foto, senha do aparelho, CPF, IMEI, defeito e custo
--   continuam fora do espelho.
-- - Sessão opaca: o navegador guarda o token, o banco guarda só o
--   SHA-256 dele. Revogar = revoked_at (logout, troca de senha, botão
--   "Encerrar sessões" no app). Expira em 4 horas.
-- - Auditoria sem email cru nem segredo: email e IP só como hash.
-- - Papel: nesta fase só 'dono'. A coluna já aceita 'funcionario' para
--   a fase seguinte (funcionário liberado pelo dono), mas nenhuma conta
--   de funcionário é criada nem aceita no login da Fase 1.

create table if not exists public.owner_accounts (
  license_id uuid primary key,
  email text not null,
  password_hash text not null,
  role text not null default 'dono'
    check (role in ('dono', 'funcionario')),
  active boolean not null default true,
  -- Plano da chave no cadastro (essencial é recusado na Edge Function;
  -- guardado para o login por email também recusar sem a chave na mão).
  plan text not null default 'completo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mesmo email pode ser dono de mais de uma loja (uma conta por licença);
-- o login por email desambigua pela senha e recusa se a mesma
-- email+senha servir para duas lojas.
create index if not exists owner_accounts_email_idx
  on public.owner_accounts (email);

alter table public.owner_accounts enable row level security;
revoke all on public.owner_accounts from anon, authenticated, public;

create table if not exists public.owner_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  license_id uuid not null,
  role text not null default 'dono'
    check (role in ('dono', 'funcionario')),
  login_method text not null default 'email'
    check (login_method in ('email', 'chave')),
  ip_hash text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists owner_sessions_license_idx
  on public.owner_sessions (license_id, expires_at);

alter table public.owner_sessions enable row level security;
revoke all on public.owner_sessions from anon, authenticated, public;

create table if not exists public.owner_audit_log (
  id bigint generated always as identity primary key,
  license_id uuid,
  event text not null,
  login_method text,
  email_hash text,
  ip_hash text,
  created_at timestamptz not null default now()
);

create index if not exists owner_audit_log_license_idx
  on public.owner_audit_log (license_id, created_at desc);

alter table public.owner_audit_log enable row level security;
revoke all on public.owner_audit_log from anon, authenticated, public;

-- Limpeza oportunista (rodar de tempos em tempos no SQL editor; não é
-- obrigatória para funcionar): sessões vencidas/revogadas antigas e
-- auditoria com mais de 1 ano.
-- delete from public.owner_sessions
--  where expires_at < now() - interval '30 days';
-- delete from public.owner_audit_log
--  where created_at < now() - interval '1 year';
