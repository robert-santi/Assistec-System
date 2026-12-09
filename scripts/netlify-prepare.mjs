import { readFileSync, writeFileSync } from "node:fs";

const url = process.env.DATABASE_URL || "";
const schemaPath = new URL("../prisma/schema.prisma", import.meta.url);
let schema = readFileSync(schemaPath, "utf8");

if (url.startsWith("postgres")) {
  schema = schema.replace('provider = "sqlite"', 'provider = "postgresql"');
  writeFileSync(schemaPath, schema);
  console.log("Prisma: provider postgresql (Netlify / DATABASE_URL)");
} else {
  console.log("Prisma: provider sqlite (local)");
}

if (!process.env.AUTH_SECRET) {
  console.warn("AUTH_SECRET não definido. Defina nas variáveis de ambiente do Netlify.");
}
