import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";

export function newPublicToken() {
  return randomBytes(18).toString("base64url");
}

export async function ensurePublicToken(osId: string, current?: string | null) {
  if (current) return current;
  const publicToken = newPublicToken();
  await prisma.workOrder.update({ where: { id: osId }, data: { publicToken } });
  return publicToken;
}

export async function currentUser() {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export async function nextNumber(kind: "os" | "quote" | "invoice" | "sale") {
  // upsert abre transação, e o driver HTTP da Neon recusa isso.
  let s = await prisma.settings.findUnique({ where: { id: "main" } });
  if (!s) s = await prisma.settings.create({ data: { id: "main" } });
  const year = new Date().getFullYear();
  if (kind === "os") {
    const n = s.nextOsNumber;
    await prisma.settings.update({
      where: { id: "main" },
      data: { nextOsNumber: n + 1 },
    });
    return `AST-${year}-${String(n).padStart(5, "0")}`;
  }
  if (kind === "quote") {
    const n = s.nextQuoteNumber;
    await prisma.settings.update({
      where: { id: "main" },
      data: { nextQuoteNumber: n + 1 },
    });
    return `ORC-${year}-${String(n).padStart(5, "0")}`;
  }
  if (kind === "invoice") {
    const n = s.nextInvoiceNumber;
    await prisma.settings.update({
      where: { id: "main" },
      data: { nextInvoiceNumber: n + 1 },
    });
    return `NF-${year}-${String(n).padStart(5, "0")}`;
  }
  const n = s.nextSaleNumber;
  await prisma.settings.update({
    where: { id: "main" },
    data: { nextSaleNumber: n + 1 },
  });
  return `VD-${year}-${String(n).padStart(5, "0")}`;
}

export function formStr(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function formNum(fd: FormData, key: string) {
  const v = formStr(fd, key).replace(",", ".");
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function formOpt(fd: FormData, key: string) {
  const v = formStr(fd, key);
  return v ? v : null;
}

export function calcOrderTotals(
  items: { type: string; qty: number; unitPrice: number }[],
  discount: number
) {
  const laborTotal = items
    .filter((i) => i.type === "SERVICO")
    .reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const partsTotal = items
    .filter((i) => i.type === "PECA")
    .reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const total = Math.max(0, laborTotal + partsTotal - discount);
  return { laborTotal, partsTotal, discount, total };
}
