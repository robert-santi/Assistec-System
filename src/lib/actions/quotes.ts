"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  assertDiscountWithinSubtotal,
  currentUser,
  formNum,
  formOpt,
  formStr,
  nextNumber,
  newPublicToken,
} from "./helpers";
import { QUOTE_STATUS } from "@/lib/constants";
import {
  enumOf,
  moneyNonNegative,
  parseItemsJson,
  parseOrThrow,
  quoteItemsSchema,
} from "@/lib/validation";

export async function createQuote(formData: FormData) {
  const user = await currentUser();
  const customerId = formStr(formData, "customerId");
  if (!customerId) throw new Error("Cliente obrigatório.");
  // Itens validados campo a campo (zod): tipo fechado, quantidade e
  // preço nunca negativos, chave extra no JSON é descartada — nada de
  // mass assignment direto para o banco. Linha em branco do formulário
  // é ignorada, como antes.
  const rawItems = parseItemsJson(formStr(formData, "itemsJson"), "Itens do orçamento");
  const filledItems = Array.isArray(rawItems)
    ? rawItems.filter(
        (i) =>
          i && typeof i === "object" &&
          String((i as { description?: unknown }).description || "").trim()
      )
    : rawItems;
  const items = parseOrThrow(quoteItemsSchema, filledItems).map((i) => ({
    type: i.type,
    description: i.description,
    qty: i.qty,
    unitPrice: i.unitPrice,
    productId: i.productId || null,
  }));
  const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discount = assertDiscountWithinSubtotal(
    parseOrThrow(moneyNonNegative("Desconto"), formNum(formData, "discount")),
    subtotal
  );
  const total = Math.max(0, subtotal - discount);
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
      validUntil: (() => {
        const raw = formStr(formData, "validUntil");
        if (!raw) return new Date(Date.now() + 7 * 86400000);
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) throw new Error("Validade inválida.");
        return d;
      })(),
      items: { create: items },
    },
  });
  revalidatePath("/orcamentos");
  redirect(`/orcamentos/${q.id}`);
}

export async function setQuoteStatus(id: string, statusRaw: string, _form?: FormData) {
  const user = await currentUser();
  const status = parseOrThrow(
    enumOf(QUOTE_STATUS, "Status do orçamento inválido."),
    statusRaw
  );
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

// Sinal interno: outra conversão venceu a corrida (claim falhou) e a
// transação inteira foi desfeita — quem chamou só leva para a OS que já
// existe, sem criar uma segunda.
class QuoteAlreadyConverted extends Error {}

export async function convertQuoteToOrder(id: string, _form?: FormData) {
  const user = await currentUser();
  let osId: string;
  try {
    // Tudo numa transação com claim condicional no fim: duplo clique ou
    // duas abas convertendo ao mesmo tempo geram UMA OS só. A segunda
    // conversão encontra workOrderId já preenchido no claim, desfaz a
    // própria transação (OS/equipamento/número não ficam para trás) e
    // cai na OS existente.
    osId = await prisma.$transaction(async (tx) => {
      const q = await tx.quote.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!q) throw new Error("Orçamento não encontrado.");
      if (q.workOrderId) throw new QuoteAlreadyConverted();
      if (q.status !== "APROVADO") {
        throw new Error("Só orçamento aprovado pode virar OS.");
      }

      // WorkOrder exige equipamento. Sem equipamento no orçamento, cria
      // um mínimo do cliente para ser completado depois na OS. O tipo é
      // a chave do enum (CELULAR), igual ao cadastro normal.
      let deviceId = q.deviceId;
      if (!deviceId) {
        const device = await tx.device.create({
          data: {
            customerId: q.customerId,
            type: "CELULAR",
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

      const number = await nextNumber("os", tx);
      const os = await tx.workOrder.create({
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
      // Claim: só grava o vínculo se ninguém converteu antes. 0 linhas =
      // perdeu a corrida; lançar aqui desfaz a OS criada acima.
      const claim = await tx.quote.updateMany({
        where: { id, workOrderId: null },
        data: { workOrderId: os.id, status: "APROVADO" },
      });
      if (claim.count !== 1) throw new QuoteAlreadyConverted();
      return os.id;
    });
  } catch (error) {
    // Corrida perdida (claim) ou banco ocupado pela outra conversão:
    // se o orçamento já tem OS, é para ela que a pessoa vai.
    const existing = await prisma.quote
      .findUnique({ where: { id }, select: { workOrderId: true } })
      .catch(() => null);
    if (existing?.workOrderId) {
      redirect(`/os/${existing.workOrderId}`);
    }
    if (error instanceof QuoteAlreadyConverted) {
      throw new Error("Este orçamento já foi convertido em OS.");
    }
    throw error;
  }
  revalidatePath("/os");
  revalidatePath("/orcamentos");
  revalidatePath(`/orcamentos/${id}`);
  redirect(`/os/${osId}`);
}
