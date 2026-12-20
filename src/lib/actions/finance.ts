"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser, formNum, formOpt, formStr, requireFinance } from "./helpers";
import { recalcOrder } from "@/lib/order-totals";

export async function registerPayment(formData: FormData) {
  const user = await currentUser();
  const workOrderId = formOpt(formData, "workOrderId");
  const invoiceId = formOpt(formData, "invoiceId");
  const customerId = formOpt(formData, "customerId");
  const amount = formNum(formData, "amount");
  const method = formStr(formData, "method") || "PIX";
  if (amount <= 0) throw new Error("Valor inválido.");
  await prisma.payment.create({
    data: {
      customerId,
      workOrderId,
      invoiceId,
      userId: user.id,
      method,
      amount,
      installments: formNum(formData, "installments") || 1,
      status: "PAGO",
      notes: formOpt(formData, "notes"),
      paidAt: formStr(formData, "paidAt") ? new Date(formStr(formData, "paidAt")) : new Date(),
    },
  });
  if (workOrderId) {
    await recalcOrder(workOrderId);
    await prisma.workOrderEvent.create({
      data: {
        workOrderId,
        userId: user.id,
        type: "PAGAMENTO",
        message: `Pagamento de ${amount.toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })} via ${method}.`,
      },
    });
    revalidatePath(`/os/${workOrderId}`);
  }
  revalidatePath("/financeiro");
  revalidatePath("/notas");
}

export async function upsertPayable(formData: FormData) {
  await requireFinance();
  const id = formStr(formData, "id");
  const data = {
    supplierId: formOpt(formData, "supplierId"),
    description: formStr(formData, "description"),
    amount: formNum(formData, "amount"),
    dueDate: new Date(formStr(formData, "dueDate") || Date.now()),
    notes: formOpt(formData, "notes"),
  };
  if (!data.description || !data.amount) throw new Error("Descrição e valor obrigatórios.");
  if (id) await prisma.payable.update({ where: { id }, data });
  else await prisma.payable.create({ data });
  revalidatePath("/financeiro");
}

export async function payPayable(id: string, _form?: FormData) {
  await requireFinance();
  await prisma.payable.update({
    where: { id },
    data: { status: "PAGO", paidAt: new Date() },
  });
  revalidatePath("/financeiro");
}
