import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const existing = await prisma.user.count();
  if (existing > 0) {
    console.log("Banco já tem usuários — seed ignorado.");
    return;
  }

  // Credenciais do primeiro acesso (versão desktop).
  // Se ADMIN_EMAIL/ADMIN_PASSWORD não forem definidos, usa o acesso
  // padrão abaixo — TROQUE A SENHA no primeiro login (Equipe > editar
  // o usuário > Nova senha). O aviso também é impresso no console.
  const email = (process.env.ADMIN_EMAIL || "admin@assistec.local").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "admin123";
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    console.warn(
      "ATENÇÃO: usando o acesso padrão do primeiro uso — e-mail admin@assistec.local, senha admin123. Troque a senha no primeiro login (Equipe > editar o usuário)."
    );
  }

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

  await prisma.user.create({
    data: {
      name: "Administrador",
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: "ADMIN",
    },
  });

  console.log("Administrador criado.");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
