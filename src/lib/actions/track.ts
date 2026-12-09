"use server";

import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { ensurePublicToken, formStr } from "./helpers";

export async function lookupOs(formData: FormData) {
  const raw = formStr(formData, "code").replace(/\s+/g, "");
  if (!raw) redirect("/acompanhar?erro=1");

  const os = await prisma.workOrder.findFirst({
    where: {
      OR: [{ publicToken: raw }, { number: raw.toUpperCase() }],
    },
    select: { id: true, publicToken: true, number: true },
  });

  if (!os) {
    const loose = await prisma.workOrder.findFirst({
      where: { number: { contains: raw } },
      select: { id: true, publicToken: true },
    });
    if (!loose) redirect("/acompanhar?erro=1");
    const token = await ensurePublicToken(loose.id, loose.publicToken);
    redirect(`/acompanhar/${token}`);
  }

  const token = await ensurePublicToken(os.id, os.publicToken);
  redirect(`/acompanhar/${token}`);
}
