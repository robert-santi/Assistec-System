import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // O seed só garante as configurações iniciais. Ele NÃO cria usuário:
  // no primeiro acesso o programa abre a tela de configuração inicial,
  // onde quem instalou cria o próprio usuário e senha de administrador.
  await prisma.settings.upsert({
    where: { id: "main" },
    update: {},
    create: {
      id: "main",
      companyName: "Assistec System",
      tradeName: "Assistec System",
      document: "",
      phone: "",
      email: "",
      website: "",
      city: "",
      state: "RS",
    },
  });

  // Limpa placeholders herdados de versões antigas em instalações já
  // existentes (só os valores exatos; o que a loja preencheu fica intacto).
  const placeholders: [string, string][] = [
    ["complement", "Delivery e atendimento no local"],
    ["number", "—"],
    ["email", "contato@assistecsystem.com.br"],
    ["website", "assistecsystem.netlify.app"],
  ];
  for (const [field, value] of placeholders) {
    await prisma.settings.updateMany({
      where: { id: "main", [field]: value },
      data: { [field]: "" },
    });
  }

  console.log("Configurações iniciais garantidas.");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
