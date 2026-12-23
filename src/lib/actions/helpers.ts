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

type NumberClient = Pick<typeof prisma, "settings">;

export async function nextNumber(
  kind: "os" | "quote" | "invoice" | "sale",
  client: NumberClient = prisma
) {
  // Incremento atômico no banco: duas gravações ao mesmo tempo nunca
  // recebem o mesmo número (antes lia, somava e gravava em passos soltos).
  await client.settings.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: {},
  });
  const year = new Date().getFullYear();
  if (kind === "os") {
    const s = await client.settings.update({
      where: { id: "main" },
      data: { nextOsNumber: { increment: 1 } },
      select: { nextOsNumber: true },
    });
    return `OS-${String(s.nextOsNumber - 1).padStart(3, "0")}`;
  }
  if (kind === "quote") {
    const s = await client.settings.update({
      where: { id: "main" },
      data: { nextQuoteNumber: { increment: 1 } },
      select: { nextQuoteNumber: true },
    });
    return `ORC-${year}-${String(s.nextQuoteNumber - 1).padStart(5, "0")}`;
  }
  if (kind === "invoice") {
    const s = await client.settings.update({
      where: { id: "main" },
      data: { nextInvoiceNumber: { increment: 1 } },
      select: { nextInvoiceNumber: true },
    });
    return `NF-${year}-${String(s.nextInvoiceNumber - 1).padStart(5, "0")}`;
  }
  const s = await client.settings.update({
    where: { id: "main" },
    data: { nextSaleNumber: { increment: 1 } },
    select: { nextSaleNumber: true },
  });
  return `VD-${year}-${String(s.nextSaleNumber - 1).padStart(5, "0")}`;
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
