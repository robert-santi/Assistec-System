"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formNum, formOpt, formStr } from "./helpers";

export async function upsertProduct(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  const data = {
    sku: formStr(formData, "sku"),
    name: formStr(formData, "name"),
    brand: formOpt(formData, "brand"),
    category: formStr(formData, "category") || "PECA",
    ncm: formOpt(formData, "ncm"),
    barcode: formOpt(formData, "barcode"),
    tags: formOpt(formData, "tags"),
    costPrice: formNum(formData, "costPrice"),
    salePrice: formNum(formData, "salePrice"),
    minStock: formNum(formData, "minStock") || 1,
    location: formOpt(formData, "location"),
    supplierId: formOpt(formData, "supplierId"),
    active: formStr(formData, "active") !== "false",
  };
  if (!data.sku || !data.name) throw new Error("SKU e nome são obrigatórios.");
  if (id) {
    await prisma.product.update({ where: { id }, data });
  } else {
    await prisma.product.create({
      data: { ...data, stock: formNum(formData, "stock") },
    });
  }
  revalidatePath("/estoque");
  if (!id) redirect("/estoque");
}

export async function setProductActive(id: string, active: boolean, _form?: FormData) {
  await currentUser();
  await prisma.product.update({ where: { id }, data: { active } });
  revalidatePath("/estoque");
}

export async function deleteProduct(id: string, _form?: FormData) {
  await currentUser();
  const used = await prisma.workOrderItem.count({ where: { productId: id } });
  if (used > 0) {
    await prisma.product.update({ where: { id }, data: { active: false } });
  } else {
    await prisma.stockMovement.deleteMany({ where: { productId: id } });
    await prisma.product.delete({ where: { id } });
  }
  revalidatePath("/estoque");
}

const MOVE_TYPES = ["ENTRADA", "SAIDA", "AJUSTE", "AJUSTE_MENOS"] as const;

async function applyStockMove(formData: FormData) {
  const user = await currentUser();
  const productId = formStr(formData, "productId");
  const typeRaw = formStr(formData, "type") || "ENTRADA";
  const type = (MOVE_TYPES as readonly string[]).includes(typeRaw) ? typeRaw : "ENTRADA";
  const qty = formNum(formData, "qty");
  const reason = formOpt(formData, "reason");
  if (!productId || qty <= 0) throw new Error("Escolha o produto e uma quantidade maior que zero.");
  const delta = type === "SAIDA" || type === "AJUSTE_MENOS" ? -qty : qty;
  const p = await prisma.product.findUnique({ where: { id: productId } });
  if (!p) throw new Error("Produto não encontrado.");
  if (p.stock + delta < 0)
    throw new Error(
      `Estoque não pode ficar negativo: ${p.name} tem ${p.stock} e a saída é de ${qty}.`
    );
  await prisma.$transaction([
    prisma.product.update({
      where: { id: productId },
      data: { stock: { increment: delta } },
    }),
    prisma.stockMovement.create({
      data: { productId, type, qty, reason, userId: user.id },
    }),
  ]);
  revalidatePath("/estoque");
  return { productName: p.name, newStock: p.stock + delta };
}

export async function moveStock(formData: FormData) {
  await applyStockMove(formData);
}

// Versão para o modal "Lançar manualmente": devolve erro/sucesso para a
// tela em vez de quebrar a página com exceção.
export async function moveStockAction(
  _prev: { ok?: boolean; error?: string; message?: string },
  formData: FormData
): Promise<{ ok?: boolean; error?: string; message?: string }> {
  try {
    const { productName, newStock } = await applyStockMove(formData);
    return { ok: true, message: `Movimento lançado. ${productName} agora tem ${newStock} em estoque.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Não foi possível lançar o movimento." };
  }
}
