import { PrismaClient } from "@prisma/client";
import { spawnSync } from "node:child_process";

const prisma = new PrismaClient();

try {
  const users = await prisma.user.count();
  if (users === 0) {
    console.log("Banco vazio — rodando seed da Assistec System…");
    const r = spawnSync("npx", ["tsx", "prisma/seed.ts"], {
      stdio: "inherit",
      shell: true,
    });
    if (r.status !== 0) process.exit(r.status ?? 1);
  } else {
    console.log(`Banco já tem ${users} usuário(s) — seed ignorado.`);
  }
} finally {
  await prisma.$disconnect();
}
