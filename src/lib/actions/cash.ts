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
} from "./helpers";
import {
  moneyNonNegative,
  parseItemsJson,
  parseOrThrow,
  saleItemsSchema,
} from "@/lib/validation";
import { z } from "zod";
import { validateSalePayments, type SalePaymentInput } from "@/lib/metrics";

async function openRegister() {
  return prisma.cashRegister.findFirst({
    where: { status: "ABERTO" },
    orderBy: { openedAt: "desc" },
  });
}

export async function openCash(formData: FormData) {
  const user = await currentUser();
  const existing = await openRegister();
  if (existing) throw new Error("Já existe um caixa aberto.");
  await prisma.cashRegister.create({
    data: {
      openedById: user.id,
      openingAmount: parseOrThrow(
        moneyNonNegative("Valor de abertura"),
        formNum(formData, "openingAmount")
      ),
      notes: formOpt(formData, "notes"),
      status: "ABERTO",
    },
  });
  revalidatePath("/caixa");
}

export async function cashMovement(formData: FormData) {
  const user = await currentUser();
  const reg = await openRegister();
  if (!reg) throw new Error("Abra o caixa primeiro.");
  const amount = formNum(formData, "amount");
  const type = parseOrThrow(
    z.enum(["SANGRIA", "SUPRIMENTO"], { error: "Tipo de movimento inválido." }),
    formStr(formData, "type") || "SANGRIA"
  );
  if (!(amount > 0) || !Number.isFinite(amount)) throw new Error("Informe o valor.");
  await prisma.cashMovement.create({
    data: {
      registerId: reg.id,
      userId: user.id,
      type,
      method: "DINHEIRO",
      amount,
      notes: formOpt(formData, "notes"),
    },
  });
  revalidatePath("/caixa");
}

function isRedirect(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

function saleError(error: unknown) {
  const message = error instanceof Error ? error.message : "Não foi possível gravar a venda.";
  if (/postgres|prisma|neon|DATABASE_URL|password|transaction/i.test(message)) {
    return "Não foi possível gravar a venda. Tente de novo.";
  }
  return message.slice(0, 240);
}

export async function checkoutSale(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await currentUser();
  try {
    const dbUser =
      (await prisma.user.findUnique({ where: { id: session.id } })) ||
      (await prisma.user.findUnique({ where: { email: session.email } }));
    if (!dbUser?.active) return { ok: false, error: "Sessão inválida. Saia e entre de novo." };

    const reg = await openRegister();
    if (!reg) return { ok: false, error: "Abra o caixa primeiro." };
    const methodRaw = formStr(formData, "paymentMethod") || "PIX";
    if (methodRaw === "GATEWAY") return { ok: false, error: "Gateway online ainda não está ativo." };
    const method = parseOrThrow(
      z.enum(["DINHEIRO", "PIX", "CREDITO", "DEBITO", "EM_ABERTO", "MULTIPLO"], {
        error: "Forma de pagamento inválida.",
      }),
      methodRaw
    );
    // Pagamento múltiplo: linhas por forma em paymentsJson. Sem ele,
    // vale a forma única antiga (compatibilidade).
    let paymentInputs: SalePaymentInput[] | null = null;
    const paymentsRaw = formStr(formData, "paymentsJson");
    if (paymentsRaw) {
      try {
        const parsed = JSON.parse(paymentsRaw);
        if (!Array.isArray(parsed)) throw new Error("bad");
        paymentInputs = parsed.map((r) => ({
          method: String((r as { method?: unknown })?.method || ""),
          amount: Number((r as { amount?: unknown })?.amount) || 0,
          receivedAmount:
            (r as { receivedAmount?: unknown })?.receivedAmount == null
              ? null
              : Number((r as { receivedAmount?: unknown }).receivedAmount) || null,
        }));
      } catch {
        return { ok: false, error: "Pagamento inválido. Confira as formas e valores." };
      }
    }
    const isOpen = method === "EM_ABERTO";
    if (isOpen && paymentInputs && paymentInputs.length > 0) {
      return { ok: false, error: "Venda em aberto não combina com pagamento múltiplo." };
    }
    const customerId = formOpt(formData, "customerId");
    const discountRaw = parseOrThrow(
      moneyNonNegative("Desconto"),
      formNum(formData, "discount")
    );
    const rawItems = parseItemsJson(formStr(formData, "itemsJson"), "Itens da venda");
    const normalizedItems = Array.isArray(rawItems)
      ? rawItems.map((item) => {
          const i = (item || {}) as { productId?: unknown; id?: unknown; qty?: unknown };
          return {
            productId: String(i.productId || i.id || ""),
            qty: Number(i.qty) || 0,
          };
        })
      : rawItems;
    const items = parseOrThrow(saleItemsSchema, normalizedItems);

    // Venda, itens, baixa de estoque e movimentações numa transação só:
    // falha no meio não deixa venda parcial nem estoque furado. O estoque
    // é conferido de novo dentro da transação, com baixa condicional.
    await prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: items.map((i) => i.productId) } },
      });
      const lines = items.map((i) => {
        const p = products.find((x) => x.id === i.productId);
        if (!p) throw new Error("Produto não encontrado.");
        if (p.stock < i.qty) throw new Error(`Estoque insuficiente: ${p.name}`);
        return {
          productId: p.id,
          sku: p.sku,
          description: p.name,
          qty: i.qty,
          unitPrice: p.salePrice,
          cost: p.costPrice,
          imei: p.imei1,
        };
      });
      const subtotal = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
      // Desconto conferido contra o subtotal REAL (preço do banco),
      // dentro da transação: maior que os itens recusa a venda.
      const discount = assertDiscountWithinSubtotal(discountRaw, subtotal);
      const total = Math.max(0, subtotal - discount);
      // Conferido contra o total REAL do banco: formas somando o
      // total, troco só no dinheiro (validateSalePayments).
      const payments = isOpen
        ? []
        : validateSalePayments(
            paymentInputs && paymentInputs.length
              ? paymentInputs
              : [{ method, amount: total }],
            total
          );
      const number = await nextNumber("sale", tx);
      const sale = await tx.sale.create({
        data: {
          number,
          registerId: reg.id,
          userId: dbUser.id,
          customerId,
          status: isOpen ? "EM_ABERTO" : "PAGA",
          subtotal,
          discount,
          total,
          paymentMethod: isOpen
            ? "EM_ABERTO"
            : payments.length > 1
              ? "MULTIPLO"
              : payments[0].method,
        },
      });
      for (const pay of payments) {
        await tx.salePayment.create({
          data: {
            saleId: sale.id,
            userId: dbUser.id,
            method: pay.method,
            amount: pay.amount,
            receivedAmount: pay.receivedAmount,
            changeAmount: pay.changeAmount,
          },
        });
      }
      for (const line of lines) {
        await tx.saleItem.create({
          data: {
            saleId: sale.id,
            productId: line.productId,
            sku: line.sku,
            description: line.description,
            qty: line.qty,
            unitPrice: line.unitPrice,
            cost: line.cost,
            imei: line.imei,
          },
        });
        const lowered = await tx.product.updateMany({
          where: { id: line.productId, stock: { gte: line.qty } },
          data: { stock: { decrement: line.qty } },
        });
        if (lowered.count !== 1) {
          throw new Error(`Estoque insuficiente: ${line.description}`);
        }
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            type: "SAIDA",
            qty: line.qty,
            reason: `Venda ${number}`,
            userId: dbUser.id,
          },
        });
      }
    });
    revalidatePath("/caixa");
    revalidatePath("/estoque");
    return { ok: true };
  } catch (error) {
    if (isRedirect(error)) throw error;
    return { ok: false, error: saleError(error) };
  }
}

/** Baixa de venda "em aberto" do PDV: marca como paga na forma recebida.
 *  Se for dinheiro e houver caixa aberto, o valor entra no esperado do dia
 *  como suprimento identificado. */
export async function settleOpenSale(saleId: string, formData: FormData) {
  const user = await currentUser();
  const method = formStr(formData, "method") || "PIX";
  if (!["DINHEIRO", "PIX", "DEBITO", "CREDITO"].includes(method)) {
    throw new Error("Forma de pagamento inválida.");
  }
  const sale = await prisma.sale.findUnique({ where: { id: saleId } });
  if (!sale) throw new Error("Venda não encontrada.");
  if (sale.status !== "EM_ABERTO") throw new Error("Esta venda não está em aberto.");

  // Baixa atômica e com autor: a condição status=EM_ABERTO impede baixa
  // dupla, e settledBy/settledAt registram quem recebeu e quando.
  await prisma.$transaction(async (tx) => {
    const settled = await tx.sale.updateMany({
      where: { id: saleId, status: "EM_ABERTO" },
      data: {
        status: "PAGA",
        paymentMethod: method,
        settledById: user.id,
        settledAt: new Date(),
      },
    });
    if (settled.count !== 1) throw new Error("Esta venda não está em aberto.");
    await tx.salePayment.create({
      data: { saleId, userId: user.id, method, amount: sale.total },
    });
    if (method === "DINHEIRO") {
      const reg = await tx.cashRegister.findFirst({
        where: { status: "ABERTO" },
        orderBy: { openedAt: "desc" },
      });
      // Se a venda é do próprio caixa aberto, ela já entra no esperado como
      // venda em dinheiro; o suprimento só é necessário para venda de outro
      // caixa (senão contaria duas vezes).
      if (reg && reg.id !== sale.registerId) {
        await tx.cashMovement.create({
          data: {
            registerId: reg.id,
            userId: user.id,
            type: "SUPRIMENTO",
            method: "DINHEIRO",
            amount: sale.total,
            notes: `Baixa venda ${sale.number}`,
          },
        });
      }
    }
  });

  revalidatePath("/caixa");
  revalidatePath("/financeiro");
  revalidatePath("/painel");
}

export async function closeCash(formData: FormData) {
  const user = await currentUser();
  const reg = await openRegister();
  if (!reg) throw new Error("Nenhum caixa aberto.");
  const sales = await prisma.sale.findMany({
    where: { registerId: reg.id, status: "PAGA" },
    include: { payments: { select: { method: true, amount: true } } },
  });
  const moves = await prisma.cashMovement.findMany({ where: { registerId: reg.id } });
  const salesTotal = sales.reduce((s, x) => s + x.total, 0);
  // Dinheiro na gaveta: linha DINHEIRO do pagamento múltiplo; venda
  // antiga sem linhas vale pela forma gravada.
  const cashSales = sales.reduce((sum, sale) => {
    if (sale.payments.length) {
      return sum + sale.payments.filter((p) => p.method === "DINHEIRO").reduce((a, p) => a + p.amount, 0);
    }
    return sum + (sale.paymentMethod === "DINHEIRO" ? sale.total : 0);
  }, 0);
  const sangria = moves.filter((m) => m.type === "SANGRIA").reduce((s, x) => s + x.amount, 0);
  const suprimento = moves.filter((m) => m.type === "SUPRIMENTO").reduce((s, x) => s + x.amount, 0);
  const expected = reg.openingAmount + cashSales + suprimento - sangria;
  const counted = parseOrThrow(
    moneyNonNegative("Valor contado"),
    formNum(formData, "countedAmount")
  );
  await prisma.cashRegister.update({
    where: { id: reg.id },
    data: {
      status: "FECHADO",
      closedAt: new Date(),
      closedById: user.id,
      countedAmount: counted,
      expectedAmount: expected,
      difference: counted - expected,
      notes: formOpt(formData, "notes") || `Vendas ${salesTotal.toFixed(2)}`,
    },
  });
  revalidatePath("/caixa");
  redirect("/caixa?tab=historico");
}
