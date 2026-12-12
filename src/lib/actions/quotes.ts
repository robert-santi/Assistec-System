"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formNum, formOpt, formStr, nextNumber, newPublicToken } from "./helpers";

export async function createQuote(formData: FormData) {
  const user = await currentUser();
  const customerId = formStr(formData, "customerId");
  if (!customerId) throw new Error("Cliente obrigatório.");
  const itemsRaw = formStr(formData, "itemsJson");
  const items = itemsRaw
    ? (JSON.parse(itemsRaw) as {
        type: string;
        description: string;
        qty: number;
        unitPrice: number;
        productId?: string | null;
      }[])
    : [];
  const discount = formNum(formData, "discount");
  const total = Math.max(
    0,
    items.reduce((s, i) => s + i.qty * i.unitPrice, 0) - discount
  );
  const number = await nextNumber("quote");
  const q = await prisma.quote.create({
    data: {
      number,
      customerId,
      deviceId: formOpt(formData, "deviceId"),
      workOrderId: formOpt(formData, "workOrderId"),
      userId: user.id,
      status: "RASCUNHO",
      notes: formOpt(formData, "notes"),
      discount,
      total,
      validUntil: formStr(formData, "validUntil")
        ? new Date(formStr(formData, "validUntil"))
        : new Date(Date.now() + 7 * 86400000),
      items: { create: items },
    },
  });
  revalidatePath("/orcamentos");
  redirect(`/orcamentos/${q.id}`);
}

export async function setQuoteStatus(id: string, status: string, _form?: FormData) {
  const user = await currentUser();
  const q = await prisma.quote.update({ where: { id }, data: { status } });
  if (status === "APROVADO" && q.workOrderId) {
    await prisma.workOrder.update({
      where: { id: q.workOrderId },
      data: { status: "EM_REPARO", approvedAt: new Date() },
    });
    await prisma.workOrderEvent.create({
      data: {
        workOrderId: q.workOrderId,
        userId: user.id,
        type: "ORCAMENTO",
        message: `Orçamento ${q.number} aprovado.`,
      },
    });
  }
  revalidatePath("/orcamentos");
  revalidatePath(`/orcamentos/${id}`);
}

export async function convertQuoteToOrder(id: string, _form?: FormData) {
  const user = await currentUser();
  const q = await prisma.quote.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!q) throw new Error("Orçamento não encontrado.");
  // Proteção contra conversão dupla: já convertido, só leva para a OS.
  if (q.workOrderId) redirect(`/os/${q.workOrderId}`);
  if (q.status !== "APROVADO") {
    throw new Error("Só orçamento aprovado pode virar OS.");
  }

  // WorkOrder exige equipamento. Sem equipamento no orçamento, cria um
  // mínimo do cliente para ser completado depois na OS.
  let deviceId = q.deviceId;
  if (!deviceId) {
    const device = await prisma.device.create({
      data: {
        customerId: q.customerId,
        type: "Celular",
        brand: "A definir",
        model: "A definir",
        notes: `Equipamento criado na conversão do orçamento ${q.number} — completar os dados.`,
      },
    });
    deviceId = device.id;
  }

  const laborTotal = q.items
    .filter((i) => i.type !== "PECA")
    .reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const partsTotal = q.items
    .filter((i) => i.type === "PECA")
    .reduce((s, i) => s + i.qty * i.unitPrice, 0);

  const number = await nextNumber("os");
  const os = await prisma.workOrder.create({
    data: {
      number,
      publicToken: newPublicToken(),
      customerId: q.customerId,
      deviceId,
      attendantId: user.id,
      status: "ABERTA",
      reportedIssue: q.notes || `Orçamento ${q.number} aprovado`,
      laborTotal,
      partsTotal,
      discount: q.discount,
      total: q.total,
      paymentStatus: "PENDENTE",
      items: {
        create: q.items.map((i) => ({
          type: i.type,
          description: i.description,
          productId: i.productId,
          qty: i.qty,
          unitPrice: i.unitPrice,
        })),
      },
      events: {
        create: {
          userId: user.id,
          type: "CRIADA",
          message: `OS gerada a partir do orçamento ${q.number}.`,
        },
      },
    },
  });
  await prisma.quote.update({
    where: { id },
    data: { workOrderId: os.id, status: "APROVADO" },
  });
  revalidatePath("/os");
  revalidatePath("/orcamentos");
  revalidatePath(`/orcamentos/${id}`);
  redirect(`/os/${os.id}`);
}
