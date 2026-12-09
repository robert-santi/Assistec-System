import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  const name = process.env.ADMIN_NAME || "Administrador";
  if (!email || !password) {
    throw new Error("ADMIN_EMAIL e ADMIN_PASSWORD são obrigatórios.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const current = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });

  if (current) {
    await prisma.user.update({
      where: { id: current.id },
      data: { email, name, passwordHash, active: true, role: "ADMIN" },
    });
  } else {
    await prisma.user.create({
      data: { email, name, passwordHash, active: true, role: "ADMIN" },
    });
  }

  console.log("Administrador atualizado.");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
