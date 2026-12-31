import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getAppSyncState, triggerAppSync } from "@/lib/owner-commands";

// Estado da fila de comandos do App Assistec System para a tela de
// sincronização do PC. Só com sessão do programa: a fila mexe em
// cliente/OS/venda, então ninguém de fora consulta nem dispara.
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, state: getAppSyncState() });
}

export async function POST() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, state: triggerAppSync() });
}
