import { PrismaClient } from "@prisma/client";

// Versão desktop/offline: SQLite local, sem adapter externo.
// DATABASE_URL é definida pelo Electron (arquivo .db na pasta de dados
// do usuário) ou por .env no desenvolvimento (ex.: file:./dev.db).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const url = process.env.DATABASE_URL || "file:./assistec.db";
  return new PrismaClient({
    datasourceUrl: url,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
