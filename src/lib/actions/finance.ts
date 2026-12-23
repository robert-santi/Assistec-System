"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser, formNum, formOpt, formStr, requireFinance } from "./helpers";
import { recalcOrder } from "@/lib/order-totals";
import { PAYMENT_METHODS } from "@/lib/constants";
import { enumOf, parseOrThrow } from "@/lib/validation";
import { z } from "zod";

export async function registerPayment(formData: FormData) {
  const user = await currentUser();
  const workOrderId = formOpt(formData, "workOrderId");
  const invoiceId = formOpt(formData, "invoiceId");
  const customerId = formOpt(formData, "customerId");
  const amount = formNum(formData, "amount");
  const method = parseOrThrow(
    enumOf(PAYMENT_METHODS, "Forma de pagamento inválida."),
    formStr(formData, "method") || "PIX"
  );
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("Valor inválido.");
  const installments = parseOrThrow(
    z
      .number({ error: "Parcelas inválidas." })
      .finite("Parcelas inválidas.")
      .int("Parcelas inválidas.")
      .positive("Parcelas precisam ser pelo menos 1.")
      .max(60, "Parcelas demais. Confira o valor."),
    Math.trunc(formNum(formData, "installments") || 1)
  );
  const paidAtRaw = formStr(formData, "paidAt");
  const paidAt = paidAtRaw ? new Date(paidAtRaw) : new Date();
  if (Number.isNaN(paidAt.getTime())) throw new Error("Data do pagamento inválida.");
  await prisma.payment.create({
    data: {
      customerId,
      workOrderId,
      invoiceId,
      userId: user.id,
      method,
      amount,
      installments,
      status: "PAGO",
      notes: formOpt(formData, "notes"),
      paidAt,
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
  if (!data.description || !(data.amount > 0) || !Number.isFinite(data.amount)) {
    throw new Error("Descrição e valor maior que zero são obrigatórios.");
  }
  if (Number.isNaN(data.dueDate.getTime())) throw new Error("Vencimento inválido.");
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
