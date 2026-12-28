"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formNum, formOpt, formStr, requireFinance } from "./helpers";
import { recalcOrder } from "@/lib/order-totals";
import { PAYMENT_METHODS } from "@/lib/constants";
import { enumOf, parseOrThrow } from "@/lib/validation";
import { z } from "zod";
import { randomUUID } from "crypto";
import { scheduleDates, splitInstallments, round2 } from "@/lib/metrics";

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
    customerId: formOpt(formData, "customerId"),
    kind: formStr(formData, "kind") === "RECEBER" ? "RECEBER" : "PAGAR",
    category: formOpt(formData, "category"),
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

/**
 * Lançamento financeiro completo: conta a pagar ou a receber, única,
 * recorrente (mensal/semanal, valor cheio a cada vez) ou parcelada
 * (valor total dividido em N vencimentos). Irmãs ligadas por groupId.
 */
export async function createFinanceEntry(formData: FormData) {
  await requireFinance();
  const kind = formStr(formData, "kind") === "RECEBER" ? "RECEBER" : "PAGAR";
  const description = formStr(formData, "description");
  const amount = formNum(formData, "amount");
  const dueDate = new Date(formStr(formData, "dueDate") || Date.now());
  const modeRaw = formStr(formData, "mode") || "UNICA";
  const mode = ["UNICA", "RECORRENTE", "PARCELADA"].includes(modeRaw)
    ? modeRaw
    : "UNICA";
  const interval = formStr(formData, "interval") === "SEMANAL" ? "SEMANAL" : "MENSAL";
  const count = Math.max(
    1,
    Math.min(60, Math.trunc(formNum(formData, "count") || 1))
  );
  if (!description || !(amount > 0) || !Number.isFinite(amount)) {
    throw new Error("Descrição e valor maior que zero são obrigatórios.");
  }
  if (Number.isNaN(dueDate.getTime())) throw new Error("Vencimento inválido.");
  if (mode !== "UNICA" && count < 2) {
    throw new Error("Recorrência/parcelas precisam de pelo menos 2 vezes.");
  }
  const base = {
    kind,
    description,
    category: formOpt(formData, "category"),
    supplierId: kind === "PAGAR" ? formOpt(formData, "supplierId") : null,
    customerId: kind === "RECEBER" ? formOpt(formData, "customerId") : null,
    notes: formOpt(formData, "notes"),
  };
  if (mode === "UNICA") {
    await prisma.payable.create({ data: { ...base, amount, dueDate } });
  } else {
    const dates = scheduleDates(dueDate, count, interval);
    const amounts =
      mode === "PARCELADA" ? splitInstallments(amount, count) : dates.map(() => amount);
    const groupId = randomUUID();
    await prisma.$transaction(
      dates.map((date, i) =>
        prisma.payable.create({
          data: {
            ...base,
            amount: amounts[i],
            dueDate: date,
            groupId,
            recurrence: mode === "RECORRENTE" ? interval : null,
            installmentNumber: mode === "PARCELADA" ? i + 1 : null,
            installmentTotal: mode === "PARCELADA" ? count : null,
            description:
              mode === "PARCELADA"
                ? `${description} (${i + 1}/${count})`
                : description,
          },
        })
      )
    );
  }
  revalidatePath("/financeiro");
  revalidatePath("/relatorios");
}

/**
 * Baixa parcial ou total de conta a pagar/receber. Sem valor no
 * formulário, baixa o restante. Recebível baixado vira Payment (entra
 * no faturamento/relatórios uma vez só); pagar registra paidAmount.
 */
export async function settlePayable(id: string, formData?: FormData) {
  const user = await requireFinance();
  const entry = await prisma.payable.findUnique({ where: { id } });
  if (!entry) throw new Error("Lançamento não encontrado.");
  if (entry.status === "PAGO") throw new Error("Este lançamento já está baixado.");
  const remaining = round2(entry.amount - entry.paidAmount);
  const rawAmount = formData ? formNum(formData, "amount") : 0;
  const amount = rawAmount > 0 ? round2(rawAmount) : remaining;
  if (!(amount > 0) || amount > remaining + 0.009) {
    throw new Error(
      `Valor de baixa inválido: restam R$ ${remaining.toFixed(2).replace(".", ",")}.`
    );
  }
  const method = parseOrThrow(
    enumOf(PAYMENT_METHODS, "Forma de pagamento inválida."),
    (formData && formStr(formData, "method")) || "PIX"
  );
  const newPaid = round2(entry.paidAmount + amount);
  const done = newPaid + 0.009 >= entry.amount;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.payable.updateMany({
      where: { id, paidAmount: entry.paidAmount, status: { in: ["ABERTO", "PARCIAL"] } },
      data: {
        paidAmount: newPaid,
        status: done ? "PAGO" : "PARCIAL",
        paidAt: new Date(),
        paymentMethod: method,
      },
    });
    if (updated.count !== 1) {
      throw new Error("Lançamento alterado por outra baixa. Recarregue e confira.");
    }
    if (entry.kind === "RECEBER") {
      await tx.payment.create({
        data: {
          customerId: entry.customerId,
          userId: user.id,
          method,
          amount,
          status: "PAGO",
          notes: `Baixa de recebível: ${entry.description}`,
          paidAt: new Date(),
        },
      });
    }
  });
  revalidatePath("/financeiro");
  revalidatePath("/relatorios");
  revalidatePath("/");
}

export async function payPayable(id: string, form?: FormData) {
  return settlePayable(id, form);
}

export async function cancelPayable(id: string, _form?: FormData) {
  await requireFinance();
  const entry = await prisma.payable.findUnique({ where: { id } });
  if (!entry) throw new Error("Lançamento não encontrado.");
  if (entry.paidAmount > 0) {
    throw new Error("Lançamento com baixa não pode ser cancelado.");
  }
  await prisma.payable.update({ where: { id }, data: { status: "CANCELADO" } });
  revalidatePath("/financeiro");
  revalidatePath("/relatorios");
}

// Versões para formulário: erro volta como mensagem, sem derrubar a página.
export async function createFinanceEntryAction(
  _prev: { error?: string; ok?: boolean },
  formData: FormData
): Promise<{ error?: string; ok?: boolean }> {
  try {
    await createFinanceEntry(formData);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return {
      error:
        msg && msg.length <= 300 && !/prisma|sqlite|DATABASE_URL/i.test(msg)
          ? msg
          : "Não foi possível lançar. Confira os campos e tente de novo.",
    };
  }
}

export async function settlePayableFormAction(id: string, formData: FormData) {
  try {
    await settlePayable(id, formData);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Não foi possível baixar.";
    redirect(`/financeiro?erro=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}

export async function cancelPayableFormAction(id: string, _form?: FormData) {
  try {
    await cancelPayable(id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Não foi possível cancelar.";
    redirect(`/financeiro?erro=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
