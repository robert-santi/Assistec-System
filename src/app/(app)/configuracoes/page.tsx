import { Card, PageHeader } from "@/components/ui";
import { SettingsForm } from "@/components/forms/simple-forms";
import { ThemePicker } from "@/components/theme-picker";
import { UpdateCheck } from "@/components/update-check";
import { prisma } from "@/lib/prisma";

export default async function ConfigPage() {
  const s =
    (await prisma.settings.findUnique({ where: { id: "main" } })) ??
    (await prisma.settings.create({ data: { id: "main" } }));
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
        <ThemePicker />
      </Card>
      <Card className="mt-4">
        <UpdateCheck />
      </Card>
    </div>
  );
}
