import path from "path";
import { Card, PageHeader } from "@/components/ui";
import { SettingsForm } from "@/components/forms/simple-forms";
import { ThemePicker } from "@/components/theme-picker";
import { UpdateCheck } from "@/components/update-check";
import { BackupCard, EmailCard, LicenseCard } from "@/components/system-cards";
import { emailConfigForUi } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { listBackups, readBackupConfig } from "@/lib/backup";
import {
  dataDir,
  ensureLicenseOnlineCheck,
  type LicenseStatus,
} from "@/lib/license";
import { dateTime } from "@/lib/format";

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

export default async function ConfigPage() {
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
        subtitle="Dados da OS, PIX, garantia e o link do Google para pedir avaliação."
      />
      <Card>
        <SettingsForm s={s as unknown as Record<string, string | number>} />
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
        <LicenseCard statusText={licenseText(licenseStatus)} />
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
