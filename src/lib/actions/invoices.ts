"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFinance, formNum, formOpt, formStr, nextNumber } from "./helpers";

export async function createInvoice(formData: FormData) {
  const user = await requireFinance();
  const workOrderId = formOpt(formData, "workOrderId");
  const customerId = formStr(formData, "customerId");
  const type = formStr(formData, "type") || "NFS";
  if (!customerId) throw new Error("Cliente obrigatório.");

  let items: { description: string; qty: number; unitPrice: number }[] = [];
  let discount = formNum(formData, "discount");
  let tax = formNum(formData, "tax");

  if (workOrderId) {
    const os = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: { items: true },
    });
    if (!os) throw new Error("OS não encontrada.");
    items = os.items.map((i) => ({
      description: i.description,
      qty: i.qty,
      unitPrice: i.unitPrice,
    }));
    discount = os.discount;
  } else {
    const raw = formStr(formData, "itemsJson");
    const parsed = raw ? (JSON.parse(raw) as { description?: string; qty?: number; unitPrice?: number }[]) : [];
    items = parsed
      .filter((i) => (i.description || "").trim())
      .map((i) => ({
        description: String(i.description).trim(),
        qty: Number(i.qty) || 1,
        unitPrice: Number(i.unitPrice) || 0,
      }));
  }

  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const total = Math.max(0, subtotal - discount + tax);
  const number = await nextNumber("invoice");

  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw new Error("Cliente não encontrado. Recarregue a página e tente de novo.");

  const inv = await prisma.invoice.create({
    data: {
      number,
      type,
      customerId,
      workOrderId: workOrderId || null,
      userId: user.id,
      status: "EMITIDA",
      subtotal,
      discount,
      tax,
      total,
      notes: formOpt(formData, "notes"),
      issuedAt: new Date(),
      items: {
        create: items.map((i) => ({
          description: i.description,
          qty: i.qty,
          unitPrice: i.unitPrice,
        })),
      },
    },
  });
  revalidatePath("/notas");
  redirect(`/notas/${inv.id}`);
}

export async function cancelInvoice(id: string, _form?: FormData) {
  await requireFinance();
  await prisma.invoice.update({
    where: { id },
    data: { status: "CANCELADA" },
  });
  revalidatePath("/notas");
  revalidatePath(`/notas/${id}`);
}

export async function issueInvoiceFromOrder(
  workOrderId: string,
  type = "NFS",
  _form?: FormData
) {
  const fd = new FormData();
  fd.set("workOrderId", workOrderId);
  const os = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
  if (!os) throw new Error("OS não encontrada.");
  fd.set("customerId", os.customerId);
  fd.set("type", type);
  return createInvoice(fd);
}
