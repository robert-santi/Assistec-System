"use server";

import fs from "fs";
import { revalidatePath } from "next/cache";
import { currentUser, formStr } from "./helpers";
import { activateLicense } from "@/lib/license";
import {
  createBackupNow,
  requestRestore,
  writeBackupConfig,
} from "@/lib/backup";
import { prisma } from "@/lib/prisma";

export type ActionState = { ok?: boolean; error?: string; message?: string };

export async function activateLicenseAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const key = formStr(formData, "key");
  if (!key) return { error: "Cole a chave de licença." };
  const result = await activateLicense(key);
  if (!result.ok) return { error: result.error };
  revalidatePath("/configuracoes");
  return {
    ok: true,
    message: result.payload.e
      ? `Licença ativada para ${result.payload.n}, válida até ${result.payload.e
          .split("-")
          .reverse()
          .join("/")}.`
      : `Licença vitalícia ativada para ${result.payload.n}.`,
  };
}

export async function backupNowAction(): Promise<ActionState> {
  await currentUser();
  try {
    const info = await createBackupNow();
    revalidatePath("/configuracoes");
    return { ok: true, message: `Backup criado: ${info.name}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    try {
      writeBackupConfig({ lastError: msg });
    } catch {
      /* ignore */
    }
    return { error: `Não foi possível fazer o backup: ${msg}` };
  }
}

export async function saveBackupDirAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const dir = formStr(formData, "dir");
  try {
    if (dir) fs.mkdirSync(dir, { recursive: true });
    writeBackupConfig({ dir });
    revalidatePath("/configuracoes");
    return { ok: true, message: dir ? `Pasta de backup: ${dir}` : "Pasta padrão restaurada." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: `Pasta inválida ou sem permissão: ${msg}` };
  }
}

export async function requestRestoreAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await currentUser();
  const target = formStr(formData, "path");
  try {
    requestRestore(target);
    return {
      ok: true,
      message: "Restauração registrada. O programa vai reiniciar e trocar o banco.",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: msg };
  }
}

export async function markNotifiedAction(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  if (!id) return;
  await prisma.workOrder.update({
    where: { id },
    data: { notifiedAt: new Date() },
  });
  revalidatePath("/painel");
  revalidatePath(`/os/${id}`);
}
