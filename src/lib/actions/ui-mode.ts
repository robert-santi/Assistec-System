"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser } from "./helpers";

// Preferência de apresentação por funcionário (Geral x Simples). Só
// apresentação: mesmo banco, mesmas permissões, mesmos dados.
export async function setUiMode(mode: string): Promise<{ ok: boolean }> {
  const user = await currentUser();
  const uiMode = mode === "SIMPLES" ? "SIMPLES" : "GERAL";
  await prisma.user.update({ where: { id: user.id }, data: { uiMode } });
  revalidatePath("/", "layout");
  return { ok: true };
}
