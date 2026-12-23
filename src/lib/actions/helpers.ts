import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { canAccessArea, FINANCE_ROLES } from "@/lib/permissions";
import type { Role } from "@/lib/constants";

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
  // getSession confere ativo/papel/versão no banco: sessão de usuário
  // inativado ou revogada não passa daqui.
  const session = await getSession();
  // ?expirada=1 avisa o proxy para limpar o cookie em vez de devolver
  // para "/" (senão sessão revogada entra em loop de redirecionamento).
  if (!session) redirect("/login?expirada=1");
  return session;
}

// Papel conferido no banco, não só na sessão: rebaixamento depois do
// login vale na hora.
export async function requireRole(roles: Role[], message?: string) {
  const session = await currentUser();
  const me = await prisma.user.findUnique({
    where: { id: session.id },
    // Select enxuto: passwordHash nunca sai do servidor.
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      phone: true,
      active: true,
      commissionPercent: true,
      mustChangePassword: true,
      sessionVersion: true,
    },
  });
  if (!me || !me.active || !roles.includes(me.role as Role)) {
    throw new Error(
      message || "Seu usuário não tem acesso a esta área. Fale com o administrador."
    );
  }
  return me;
}

export async function requireAdmin() {
  return requireRole(["ADMIN"], "Só o administrador pode fazer isso.");
}

export async function requireFinance() {
  return requireRole(FINANCE_ROLES);
}

// Guarda de rota: URL direta de área proibida volta ao Início com aviso.
export async function guardArea(href: string) {
  const session = await currentUser();
  const me = await prisma.user.findUnique({
    where: { id: session.id },
    select: { role: true, active: true },
  });
  if (!me || !me.active || !canAccessArea(me.role, href)) {
    redirect("/?acesso=negado");
  }
  return me;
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
    return `OS-${String(n).padStart(3, "0")}`;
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
