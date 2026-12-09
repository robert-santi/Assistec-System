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
      email: "contato@assistecsystem.com.br",
      website: "assistecsystem.netlify.app",
      city: "",
      state: "RS",
    },
  });

  console.log("Configurações iniciais garantidas.");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
