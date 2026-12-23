import path from "path";
import { Card, PageHeader } from "@/components/ui";
import { SettingsForm } from "@/components/forms/simple-forms";
import { ThemePicker } from "@/components/theme-picker";
import { UpdateCheck } from "@/components/update-check";
import { BackupCard, CloudBackupCard, EmailCard, LicenseCard } from "@/components/system-cards";
import { cloudBackupStatus } from "@/lib/cloud-backup";
import { BusinessHoursCard } from "@/components/business-hours";
import { ShopLogoCard } from "@/components/shop-logo-card";
import { FiscalCard } from "@/components/fiscal-card";
import { fiscalSecretsForUi } from "@/lib/fiscal";
import { ChangeOwnPasswordForm } from "@/components/password-forms";
import { emailConfigForUi } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { listBackups, readBackupConfig } from "@/lib/backup";
import {
  dataDir,
  ensureLicenseOnlineCheck,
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
    return `Período de teste: ${status.daysLeft} ${
      status.daysLeft === 1 ? "dia restante" : "dias restantes"
    } (até ${dateTime(status.expiresAt)}). Ative uma chave para continuar depois do teste.${lastCheck}`;
  }
  if (status.kind === "active") {
    const base = status.expiresAt
      ? `Licença ativa para ${status.payload.n} (${status.payload.p}), válida até ${dateTime(status.expiresAt)}.`
      : `Licença vitalícia ativa para ${status.payload.n}.`;
    return base + lastCheck;
  }
  return `${status.message}${lastCheck}`;
}

export default async function ConfigPage({
  searchParams,
}: {
  searchParams: Promise<{ fiscal?: string; fiscalErro?: string }>;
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
  }));
  return (
    <div>
      <PageHeader
        kicker="Sistema"
        title="Configurações da oficina"
        subtitle={full ? "Dados da OS, PIX, garantia e o link do Google para pedir avaliação." : "Sua senha, o tema do sistema e as atualizações do programa."}
      />
      {full && (
      <>
      <Card>
        <SettingsForm s={s as unknown as Record<string, string | number>} />
      </Card>
      <Card className="mt-4">
        <ShopLogoCard shopLogo={s.shopLogo || ""} />
      </Card>
      <Card className="mt-4">
        <BusinessHoursCard businessHours={s.businessHours || ""} />
      </Card>
      <Card className="mt-4">
        <EmailCard config={emailConfigForUi()} />
      </Card>
      <Card className="mt-4">
        <BackupCard
          dir={cfg.dir ?? ""}
          defaultDir={path.join(dataDir(), "backups")}
          lastBackup={cfg.lastBackupAt ? dateTime(cfg.lastBackupAt) : null}
          lastError={cfg.lastError || null}
          backups={backups}
        />
      </Card>
      <Card className="mt-4">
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
      </Card>
      <Card className="mt-4">
        <LicenseCard statusText={licenseText(licenseStatus)} />
      </Card>
      <FiscalCard
        s={s}
        secrets={fiscalSecretsForUi()}
        message={sp.fiscal === "salvo" ? "Configuração fiscal salva." : sp.fiscal}
        error={sp.fiscalErro}
      />
      </>
      )}
      <Card className="mt-4">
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
      <Card className="mt-4">
        <ThemePicker />
      </Card>
      <Card className="mt-4">
        <UpdateCheck />
      </Card>
    </div>
  );
}
