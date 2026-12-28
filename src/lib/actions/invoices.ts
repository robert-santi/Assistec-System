"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  assertDiscountWithinSubtotal,
  requireFinance,
  formNum,
  formOpt,
  formStr,
  nextNumber,
} from "./helpers";
import { INVOICE_TYPES } from "@/lib/constants";
import {
  enumOf,
  invoiceItemsSchema,
  moneyNonNegative,
  parseItemsJson,
  parseOrThrow,
} from "@/lib/validation";

export async function createInvoice(formData: FormData) {
  const user = await requireFinance();
  const workOrderId = formOpt(formData, "workOrderId");
  const customerId = formStr(formData, "customerId");
  const type = parseOrThrow(
    enumOf(INVOICE_TYPES, "Tipo de documento inválido."),
    formStr(formData, "type") || "NFS"
  );
  if (!customerId) throw new Error("Cliente obrigatório.");

  let items: { description: string; qty: number; unitPrice: number }[] = [];
  let discount = parseOrThrow(
    moneyNonNegative("Desconto"),
    formNum(formData, "discount")
  );
  let tax = parseOrThrow(moneyNonNegative("Impostos"), formNum(formData, "tax"));

  if (workOrderId) {
    const os = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      include: { items: true },
    });
    if (!os) throw new Error("OS não encontrada.");
    // Peça interna fora do documento do cliente: fatura o serviço.
    items = os.items
      .filter((i) => i.type !== "PECA_INTERNA")
      .map((i) => ({
      description: i.description,
      qty: i.qty,
        unitPrice: i.unitPrice,
      }));
    discount = os.discount;
  } else {
    const rawItems = parseItemsJson(formStr(formData, "itemsJson"), "Itens da nota");
    const filledItems = Array.isArray(rawItems)
      ? rawItems.filter(
          (i) =>
            i && typeof i === "object" &&
            String((i as { description?: unknown }).description || "").trim()
        )
      : rawItems;
    items = parseOrThrow(invoiceItemsSchema, filledItems).map((i) => ({
      description: i.description,
      qty: i.qty,
      unitPrice: i.unitPrice,
    }));
  }

  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  // Vale também para o desconto herdado da OS: documento com desconto
  // maior que os itens não emite — corrige o desconto na OS antes.
  discount = assertDiscountWithinSubtotal(discount, subtotal);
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
  if (workOrderId) {
    await prisma.workOrderEvent.create({
      data: {
        workOrderId,
        userId: user.id,
        type: "NOTA",
        message: `Documento ${inv.number} emitido a partir da OS.`,
      },
    });
    revalidatePath(`/os/${workOrderId}`);
  }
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
