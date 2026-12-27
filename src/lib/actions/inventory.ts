"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formNum, formOpt, formStr } from "./helpers";
import { PRODUCT_CATEGORIES } from "@/lib/constants";
import {
  enumOf,
  moneyNonNegative,
  parseOrThrow,
  qtyNonNegative,
  qtyPositive,
} from "@/lib/validation";
import { onlyDigits, validGtin } from "@/lib/fiscal-product";
import { canSeeFinance } from "@/lib/permissions";

const FISCAL_FIELDS = [
  "ncm", "cfop", "csosn", "icmsCst", "origin", "cest", "unit", "taxUnit",
  "taxQtyFactor", "gtinTax", "pisCst", "cofinsCst", "ipiCst",
  "benefitCode", "exTipi", "icmsRate", "fcpRate", "ipiRate", "pisRate",
  "cofinsRate", "creditRate", "baseReduction",
] as const;

export async function upsertProduct(formData: FormData) {
  const user = await currentUser();
  const id = formStr(formData, "id");
  // Aba Fiscal é só ADMIN/FINANCEIRO: atendente/técnico cadastra nas
  // abas Dados/Preços e o fiscal já cadastrado é preservado (campo
  // fiscal enviado por quem não pode ver é ignorado no servidor).
  const me = await prisma.user.findUnique({
    where: { id: user.id },
    select: { role: true },
  });
  const canFiscal = canSeeFinance(me?.role || "");
  const data = {
    sku: formStr(formData, "sku"),
    name: formStr(formData, "name"),
    brand: formOpt(formData, "brand"),
    category: parseOrThrow(
      enumOf(PRODUCT_CATEGORIES, "Categoria inválida."),
      formStr(formData, "category") || "PECA"
    ),
    ncm: formOpt(formData, "ncm"),
    cfop: formOpt(formData, "cfop"),
    csosn: formOpt(formData, "csosn"),
    icmsCst: formOpt(formData, "icmsCst"),
    origin: Math.min(8, Math.max(0, Math.trunc(formNum(formData, "origin")))),
    cest: formOpt(formData, "cest"),
    unit: (formStr(formData, "unit") || "UN").toUpperCase().slice(0, 6),
    taxUnit: formOpt(formData, "taxUnit")?.toUpperCase().slice(0, 6) || null,
    taxQtyFactor: formNum(formData, "taxQtyFactor") > 0 ? formNum(formData, "taxQtyFactor") : 1,
    barcode: formOpt(formData, "barcode"),
    gtinTax: formOpt(formData, "gtinTax"),
    pisCst: formOpt(formData, "pisCst"),
    cofinsCst: formOpt(formData, "cofinsCst"),
    ipiCst: formOpt(formData, "ipiCst"),
    benefitCode: formOpt(formData, "benefitCode"),
    exTipi: formOpt(formData, "exTipi"),
    icmsRate: formStr(formData, "icmsRate") ? formNum(formData, "icmsRate") : null,
    fcpRate: formStr(formData, "fcpRate") ? formNum(formData, "fcpRate") : null,
    ipiRate: formStr(formData, "ipiRate") ? formNum(formData, "ipiRate") : null,
    pisRate: formStr(formData, "pisRate") ? formNum(formData, "pisRate") : null,
    cofinsRate: formStr(formData, "cofinsRate") ? formNum(formData, "cofinsRate") : null,
    creditRate: formStr(formData, "creditRate") ? formNum(formData, "creditRate") : null,
    baseReduction: formStr(formData, "baseReduction") ? formNum(formData, "baseReduction") : null,
    tags: formOpt(formData, "tags"),
    costPrice: parseOrThrow(moneyNonNegative("Custo"), formNum(formData, "costPrice")),
    salePrice: parseOrThrow(
      moneyNonNegative("Preço de venda"),
      formNum(formData, "salePrice")
    ),
    minStock: parseOrThrow(
      qtyNonNegative("Estoque mínimo"),
      formNum(formData, "minStock") || 1
    ),
    location: formOpt(formData, "location"),
    supplierId: formOpt(formData, "supplierId"),
    active: formStr(formData, "active") !== "false",
  };
  if (!canFiscal) {
    for (const f of FISCAL_FIELDS) {
      delete (data as Record<string, unknown>)[f];
    }
  }
  if (!data.sku || !data.name) throw new Error("SKU e nome são obrigatórios.");
  // Formato fiscal conferido no cadastro (vazio = usa padrão da loja).
  const fiscalChecks: [string, string | null, number][] = [
    ["NCM", data.ncm, 8], ["CEST", data.cest, 7], ["CFOP", data.cfop, 4],
    ["CSOSN", data.csosn, 3], ["CST do ICMS", data.icmsCst, 2],
    ["CST do PIS", data.pisCst, 2], ["CST da COFINS", data.cofinsCst, 2],
    ["CST do IPI", data.ipiCst, 2],
  ];
  for (const [label, value, len] of fiscalChecks) {
    if (value && onlyDigits(value).length !== len) {
      throw new Error(`${label} precisa de ${len} dígitos (ou deixe vazio para usar o padrão da loja).`);
    }
  }
  if (!validGtin(data.barcode)) throw new Error("GTIN/EAN inválido — confira o código de barras ou deixe vazio (SEM GTIN).");
  if (!validGtin(data.gtinTax)) throw new Error("GTIN tributável inválido — confira ou deixe vazio.");
  for (const [label, rate] of [["ICMS", data.icmsRate], ["FCP", data.fcpRate], ["IPI", data.ipiRate], ["PIS", data.pisRate], ["COFINS", data.cofinsRate], ["Crédito Simples", data.creditRate], ["Redução de base", data.baseReduction]] as const) {
    if (rate !== null && (rate < 0 || rate > 100)) throw new Error(`Alíquota ${label} precisa ficar entre 0 e 100%.`);
  }
  if (id) {
    await prisma.product.update({ where: { id }, data });
  } else {
    await prisma.product.create({
      data: {
        ...data,
        stock: parseOrThrow(
          qtyNonNegative("Estoque inicial"),
          formNum(formData, "stock")
        ),
      },
    });
  }
  revalidatePath("/estoque");
  revalidatePath("/area-fiscal");
  redirect("/estoque");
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
  // Tipo fora da lista continua caindo em ENTRADA (comportamento atual
  // da tela); quantidade negativa/zero é recusada — ajuste para menos
  // é o tipo AJUSTE_MENOS/SAIDA com quantidade positiva.
  const type = (MOVE_TYPES as readonly string[]).includes(typeRaw) ? typeRaw : "ENTRADA";
  const qty = parseOrThrow(qtyPositive(), formNum(formData, "qty"));
  const reason = formOpt(formData, "reason");
  if (!productId) throw new Error("Escolha o produto e uma quantidade maior que zero.");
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
    const msg = e instanceof Error ? e.message : "";
    console.error("moveStockAction", e);
    return {
      error:
        msg && msg.length <= 240 && !/prisma|sqlite|ENOENT|DATABASE_URL/i.test(msg)
          ? msg
          : "Não foi possível lançar o movimento. Tente novamente.",
    };
  }
}
