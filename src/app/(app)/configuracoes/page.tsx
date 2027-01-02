import { BRANCHES, BRANCH_PROFILES, branchProfile } from "@/lib/branch";
import { changeBranch } from "@/lib/actions/misc";
import path from "path";
import { Button, Card, Field, PageHeader } from "@/components/ui";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { SettingsForm } from "@/components/forms/simple-forms";
import { ThemePicker } from "@/components/theme-picker";
import { UpdateCheck } from "@/components/update-check";
import { BackupCard, CloudBackupCard, EmailCard, LicenseCard, OwnerPanelCard } from "@/components/system-cards";
import { readOwnerPanelAccountState } from "@/lib/owner-account";
import { cloudBackupStatus } from "@/lib/cloud-backup";
import { BusinessHoursCard } from "@/components/business-hours";
import { ShopLogoCard } from "@/components/shop-logo-card";
import { PlanLockedCard } from "@/components/plan-lock";
import { ChangeOwnPasswordForm } from "@/components/password-forms";
import { emailConfigForUi } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { listBackups, readBackupConfig } from "@/lib/backup";
import {
  dataDir,
  ensureLicenseOnlineCheck,
  getPlanTier,
  planLabel,
  PLAN_PRICES,
  type LicenseStatus,
} from "@/lib/license";
import { dateTime } from "@/lib/format";
import { getSession } from "@/lib/auth";
import { canSeeFinance } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function licenseText(status: LicenseStatus) {
  const lastCheck = status.lastOnlineCheckAt
    ? ` Última conferência online: ${dateTime(status.lastOnlineCheckAt)}.`
    : " Ainda sem conferência online.";
  if (status.kind === "trial") {
    return `Período de teste do plano Completo: ${status.daysLeft} ${
      status.daysLeft === 1 ? "dia restante" : "dias restantes"
    } (até ${dateTime(status.expiresAt)}). Depois do teste, Essencial ${PLAN_PRICES.essencial} (programa local) ou Completo ${PLAN_PRICES.completo} (com nuvem e fiscal).${lastCheck}`;
  }
  if (status.kind === "active") {
    const tier = getPlanTier();
    const plano = `plano ${planLabel(tier)} (${PLAN_PRICES[tier]})`;
    const base = status.expiresAt
      ? `Licença ativa para ${status.payload.n} — ${plano}, válida até ${dateTime(status.expiresAt)}.`
      : `Licença vitalícia ativa para ${status.payload.n} — ${plano}.`;
    return base + lastCheck;
  }
  return `${status.message}${lastCheck}`;
}

export default async function ConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ secao?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const me = session
    ? await prisma.user.findUnique({
        where: { id: session.id },
        select: { role: true },
      })
    : null;
  // Admin e financeiro veem tudo; atendente/técnico só Minha senha, Tema
  // e Atualizações. Email/backup/licença/horário/dados da loja são da
  // loja, definidos pelo admin e valem para todos.
  const full = canSeeFinance(me?.role || "");
  // Seções da lateral em acordeão: cada subitem abre Configurações já
  // na seção, sem o paredão de cards. Atendente/técnico só enxerga
  // Minha senha, Tema e Atualizações — seção proibida cai em Minha senha.
  const SECTIONS = [
    { id: "loja", label: "Loja e impressos", finance: true },
    { id: "horarios", label: "Horários", finance: true },
    { id: "email", label: "Email", finance: true },
    { id: "backup-local", label: "Backup local", finance: true },
    { id: "backup-nuvem", label: "Backup na nuvem", finance: true },
    { id: "licenca", label: "Licença", finance: true },
    { id: "painel", label: "Painel do administrador", finance: true },
    { id: "minha-senha", label: "Minha senha", finance: false },
    { id: "tema", label: "Tema", finance: false },
    { id: "atualizacoes", label: "Atualizações", finance: false },
  ];
  const visibleSections = SECTIONS.filter((x) => full || !x.finance);
  const secao = visibleSections.some((x) => x.id === sp.secao)
    ? sp.secao!
    : full
      ? "loja"
      : "minha-senha";
  // O layout já disparou a reconferência quando devida; aqui ela só
  // reaproveita o resultado/cache, sem nova chamada de rede.
  const licenseStatus = await ensureLicenseOnlineCheck();
  const s =
    (await prisma.settings.findUnique({ where: { id: "main" } })) ??
    (await prisma.settings.create({ data: { id: "main" } }));
  const cfg = readBackupConfig();
  const backups = listBackups().map((b) => ({
    name: b.name,
    path: b.path,
    sizeKb: Math.round(b.size / 1024),
    when: dateTime(b.modifiedAt),
    // Cópia de segurança automática aparece com nome claro na lista:
    // é ela que permite voltar atrás depois de um restore/migração.
    label:
      b.kind === "pre-restore"
        ? "Cópia de segurança (antes da restauração)"
        : b.kind === "pre-migracao"
          ? "Cópia de segurança (antes da atualização)"
          : undefined,
  }));
  return (
    <div>
      <PageHeader
        kicker="Sistema"
        title="Configurações da oficina"
        subtitle={full ? "Dados da OS, PIX, garantia e o link do Google para pedir avaliação." : "Sua senha, o tema do sistema e as atualizações do programa."}
      />
      <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Seções das configurações">
        {visibleSections.map((x) => (
          <Link
            key={x.id}
            href={`/configuracoes?secao=${x.id}`}
            role="tab"
            aria-selected={secao === x.id}
            className={cn(
              "flex min-h-9 items-center rounded-xl px-3 text-[13px] font-semibold transition",
              secao === x.id
                ? "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_6px_18px_var(--glow)]"
                : "border border-line/70 bg-card/60 text-muted hover:text-ink"
            )}
          >
            {x.label}
          </Link>
        ))}
      </div>
      {full && secao === "loja" && (
      <>
      <Card>
        <SettingsForm s={s as unknown as Record<string, string | number>} />
      </Card>
      <Card className="mt-4">
        <p className="text-base font-bold">🏪 Ramo da loja</p>
        <p className="mb-4 mt-1 text-sm text-muted">
          Ramo atual: <strong className="text-ink">{branchProfile(s.branch).icon} {branchProfile(s.branch).label}</strong>. Trocar muda termos, telas e catálogo
          inicial — sem apagar dado nenhum. Só o administrador troca.
        </p>
        <form action={changeBranch}>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {BRANCHES.map((b) => (
              <label key={b} className="relative flex cursor-pointer items-start gap-3 rounded-[17px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4 text-sm transition hover:-translate-y-0.5 hover:border-brass/60 has-checked:border-brass has-checked:bg-brass/15 has-checked:shadow-[0_12px_28px_rgba(43,143,255,0.25)]">
                <input type="radio" name="branch" value={b} defaultChecked={s.branch === b} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brass/15 text-[22px]">{BRANCH_PROFILES[b].icon}</span>
                <span><strong className="block leading-snug">{BRANCH_PROFILES[b].label}</strong>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted">{BRANCH_PROFILES[b].description}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit">Trocar ramo</Button>
            <p className="text-xs text-muted">Preset fiscal sugerido: {branchProfile(s.branch).fiscalPreset}.</p>
          </div>
        </form>
      </Card>
      <Card className="mt-4">
        <ShopLogoCard shopLogo={s.shopLogo || ""} />
      </Card>
      <Card className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
          Fiscal
        </p>
        <p className="mb-3 mt-2 text-sm text-muted">
          Notas emitidas, integração, padrões da loja e pendências ficam na
          Área Fiscal.
        </p>
        <Button href="/area-fiscal" variant="outline" size="sm">
          Abrir Área Fiscal
        </Button>
      </Card>
      </>
      )}
      {full && secao === "horarios" && (
      <Card>
        <BusinessHoursCard businessHours={s.businessHours || ""} />
      </Card>
      )}
      {full && secao === "email" && (
      <Card>
        <EmailCard config={emailConfigForUi()} />
      </Card>
      )}
      {full && secao === "backup-local" && (
      <Card>
        <BackupCard
          dir={cfg.dir ?? ""}
          defaultDir={path.join(dataDir(), "backups")}
          lastBackup={cfg.lastBackupAt ? dateTime(cfg.lastBackupAt) : null}
          lastError={cfg.lastError || null}
          backups={backups}
        />
      </Card>
      )}
      {full && secao === "backup-nuvem" && (
      <Card>
        {getPlanTier() === "essencial" ? (
          <PlanLockedCard
            title="Backup na nuvem"
            description="Uma cópia criptografada do banco sobe todo dia para a nuvem. Se este computador queimar ou for roubado, você instala o programa em outro, ativa a mesma chave e restaura tudo. O backup local continua funcionando no Essencial — e backups já enviados para a nuvem continuam restauráveis."
          />
        ) : (
        <CloudBackupCard
          status={(() => {
            const c = cloudBackupStatus();
            return {
              configured: c.configured,
              enabled: c.enabled,
              hasLicense: c.hasLicense,
              lastUpload: c.lastUploadAt ? dateTime(c.lastUploadAt) : null,
              lastError: c.lastError,
              keep: c.keep,
            };
          })()}
        />
        )}
      </Card>
      )}
      {full && secao === "licenca" && (
      <Card>
        <LicenseCard statusText={licenseText(licenseStatus)} />
      </Card>
      )}
      {full && secao === "painel" && (
      <Card>
        {getPlanTier() === "essencial" ? (
          <PlanLockedCard
            title="Painel do administrador"
            description="Veja vendas, OS, estoque e financeiro da loja pelo celular, entrando com email e senha do dono ou com a chave de licença. Faz parte do plano Completo."
          />
        ) : (
          <OwnerPanelCard
            registeredEmail={readOwnerPanelAccountState().email || ""}
            isAdmin={me?.role === "ADMIN"}
          />
        )}
      </Card>
      )}
      {secao === "minha-senha" && (
      <Card>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Minha senha
        </p>
        <p className="mb-3 text-sm text-muted">
          Troque a senha do seu usuário. A senha dos funcionários o
          administrador redefine na tela Equipe; se o administrador esquecer
          a dele, a recuperação é na tela de login, com a chave de licença.
        </p>
        <div className="max-w-sm">
          <ChangeOwnPasswordForm />
        </div>
      </Card>
      )}
      {secao === "tema" && (
      <Card>
        <ThemePicker />
      </Card>
      )}
      {secao === "atualizacoes" && (
      <Card>
        <UpdateCheck />
      </Card>
      )}
    </div>
  );
}
