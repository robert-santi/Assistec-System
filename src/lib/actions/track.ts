"use server";

import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ensurePublicToken, formStr } from "./helpers";

// Limite simples de consultas (em memória): o link do cliente tem token
// longo, mas a tela de consulta não pode virar força bruta.
const lookupAttempts: number[] = [];

function rateLimited(): boolean {
  const now = Date.now();
  while (lookupAttempts.length && lookupAttempts[0] < now - 5 * 60_000) {
    lookupAttempts.shift();
  }
  if (lookupAttempts.length >= 30) return true;
  lookupAttempts.push(now);
  return false;
}

export async function lookupOs(formData: FormData) {
  const raw = formStr(formData, "code").replace(/\s+/g, "");
  if (!raw) redirect("/acompanhar?erro=1");
  if (rateLimited()) redirect("/acompanhar?erro=1");

  // Sem login, só o token completo do link do cliente encontra a OS.
  // Número sequencial (OS-001) NÃO troca pelo token secreto: senão
  // qualquer pessoa enumerava OS-001, OS-002... e pegava o link de
  // acompanhamento de todos os clientes.
  const byToken = await prisma.workOrder.findFirst({
    where: { publicToken: raw },
    select: { id: true, publicToken: true },
  });
  if (byToken?.publicToken) redirect(`/acompanhar/${byToken.publicToken}`);

  // Funcionário logado pode consultar pelo número da OS (balcão).
  const session = await getSession();
  if (session) {
    const os = await prisma.workOrder.findFirst({
      where: { number: raw.toUpperCase() },
      select: { id: true, publicToken: true },
    });
    if (os) {
      const token = await ensurePublicToken(os.id, os.publicToken);
      redirect(`/acompanhar/${token}`);
    }
  }

  redirect("/acompanhar?erro=1");
}
