"use server";

// Fase 2 (paridade Mercadophone): crediário (limite), troca/devolução,
// checklist de OS, assinatura na tela e inventário por código/IMEI.
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser, formNum, formOpt, formStr, requireFinance } from "./helpers";
import { CHECKLIST_ITEMS } from "@/lib/checklist";

export async function setCreditLimit(customerId: string, formData: FormData) {
  await requireFinance();
  const limit = formNum(formData, "creditLimit");
  if (!(limit >= 0) || !Number.isFinite(limit)) throw new Error("Limite inválido.");
  await prisma.customer.update({ where: { id: customerId }, data: { creditLimit: limit } });
  revalidatePath(`/clientes/${customerId}`);
}

/** Troca/devolução: estorna estoque, marca DEVOLVIDA, sangria se dinheiro. */
export async function returnSale(saleId: string, formData: FormData) {
  const user = await requireFinance();
  const reason = formOpt(formData, "reason");
  if (!reason) throw new Error("Informe o motivo da devolução.");
  const sale = await prisma.sale.findUnique({ where: { id: saleId }, include: { items: true, payments: true } });
  if (!sale) throw new Error("Venda não encontrada.");
  if (sale.status === "DEVOLVIDA") throw new Error("Esta venda já foi devolvida.");
  await prisma.$transaction(async (tx) => {
    const updated = await tx.sale.updateMany({
      where: { id: saleId, status: { not: "DEVOLVIDA" } },
      data: { status: "DEVOLVIDA", returnedAt: new Date(), returnReason: reason },
    });
    if (updated.count !== 1) throw new Error("Esta venda já foi devolvida.");
    for (const item of sale.items) {
      if (!item.productId) continue;
      await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.qty } } });
      await tx.stockMovement.create({
        data: { productId: item.productId, type: "ENTRADA", qty: item.qty, reason: `Devolução venda ${sale.number}: ${reason}`, userId: user.id },
      });
    }
    const cashBack = sale.payments.length
      ? sale.payments.filter((p) => p.method === "DINHEIRO").reduce((a, p) => a + p.amount, 0)
      : sale.paymentMethod === "DINHEIRO" && sale.status === "PAGA" ? sale.total : 0;
    if (cashBack > 0) {
      const reg = await tx.cashRegister.findFirst({ where: { status: "ABERTO" }, orderBy: { openedAt: "desc" } });
      if (reg) {
        await tx.cashMovement.create({
          data: { registerId: reg.id, userId: user.id, type: "SANGRIA", method: "DINHEIRO", amount: cashBack, notes: `Devolução venda ${sale.number}: ${reason}` },
        });
      }
    }
  });
  revalidatePath("/caixa");
  revalidatePath("/pdv");
  revalidatePath("/estoque");
}


export async function saveOsChecklist(osId: string, formData: FormData) {
  await currentUser();
  const raw = formStr(formData, "checklistJson");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("Checklist inválido."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Checklist inválido.");
  const clean: Record<string, boolean> = {};
  for (const item of CHECKLIST_ITEMS) clean[item] = Boolean((parsed as Record<string, unknown>)[item]);
  await prisma.workOrder.update({ where: { id: osId }, data: { checklistJson: JSON.stringify(clean) } });
  revalidatePath(`/os/${osId}`);
}

export async function saveOsSignature(osId: string, formData: FormData) {
  await currentUser();
  const data = formStr(formData, "signatureData");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 400_000) {
    throw new Error("Assinatura inválida.");
  }
  await prisma.workOrder.update({ where: { id: osId }, data: { signatureData: data, signedAt: new Date() } });
  revalidatePath(`/os/${osId}`);
}

/** Inventário: aplica contagem (código/IMEI bipado) ajustando estoque. */
export async function applyInventoryCount(formData: FormData) {
  const user = await requireFinance();
  let rows: { productId: string; counted: number }[];
  try {
    rows = JSON.parse(formStr(formData, "countJson"));
    if (!Array.isArray(rows)) throw new Error("bad");
  } catch { throw new Error("Contagem inválida."); }
  let adjusted = 0;
  await prisma.$transaction(async (tx) => {
    for (const row of rows.slice(0, 2000)) {
      const counted = Number(row.counted);
      if (!row.productId || !(counted >= 0) || !Number.isFinite(counted)) continue;
      const product = await tx.product.findUnique({ where: { id: String(row.productId) }, select: { stock: true } });
      if (!product || product.stock === counted) continue;
      const diff = counted - product.stock;
      await tx.product.update({ where: { id: String(row.productId) }, data: { stock: counted } });
      await tx.stockMovement.create({
        data: { productId: String(row.productId), type: diff > 0 ? "ENTRADA" : "SAIDA", qty: Math.abs(diff), reason: "Inventário (contagem por código/IMEI)", userId: user.id },
      });
      adjusted++;
    }
  });
  revalidatePath("/estoque");
  return { adjusted };
}
