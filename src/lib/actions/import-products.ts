"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser } from "./helpers";
import { parseNfe, validEan } from "@/lib/nfe";
import { normalizeText, parseCsv, rowsToSheetRows } from "@/lib/spreadsheet";
import { dateTime } from "@/lib/format";

// Erros voltam como { ok: false, error } (não throw): em produção o Next
// mascara a mensagem de erros lançados em server actions.

// Tetos de importação: planilha de loja tem centenas/milhares de linhas;
// arquivo gigante ou xlsx que descompacta sem fim (zip bomb) é recusado
// antes de travar o programa.
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMPORT_ROWS = 5000;
const MAX_IMPORT_ITEMS = 5000;

export type ImportPreviewItem = {
  name: string;
  supplierCode: string;
  barcode: string;
  ncm: string;
  cest?: string;
  gtinTax?: string;
  taxUnit?: string;
  origin?: number;
  unit: string;
  qty: number;
  costPrice: number;
  productId: string | null;
  matchedBy: "EAN" | "FORNECEDOR" | "NOME" | null;
  existingName: string | null;
  existingStock: number | null;
  existingSalePrice: number | null;
};

type ProductLite = {
  id: string;
  name: string;
  barcode: string | null;
  supplierCode: string | null;
  stock: number;
  salePrice: number;
  supplierDoc: string;
};

async function loadProducts(): Promise<ProductLite[]> {
  const products = await prisma.product.findMany({
    include: { supplier: { select: { document: true } } },
  });
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    supplierCode: p.supplierCode,
    stock: p.stock,
    salePrice: p.salePrice,
    supplierDoc: (p.supplier?.document || "").replace(/\D/g, ""),
  }));
}

/**
 * Reconhece o produto já cadastrado, nesta ordem: código de barras/EAN,
 * código do fornecedor (só do mesmo fornecedor) e nome idêntico
 * normalizado. Sem certeza, retorna null (produto novo) — nunca funde
 * produto errado.
 */
function matchProduct(
  products: ProductLite[],
  item: { name: string; barcode: string; supplierCode: string },
  supplierDoc: string
): { product: ProductLite; by: "EAN" | "FORNECEDOR" | "NOME" } | null {
  const ean = validEan(item.barcode);
  if (ean) {
    const hit = products.find((p) => validEan(p.barcode || "") === ean);
    if (hit) return { product: hit, by: "EAN" };
  }
  if (item.supplierCode && supplierDoc) {
    const hit = products.find(
      (p) => p.supplierCode === item.supplierCode && p.supplierDoc === supplierDoc
    );
    if (hit) return { product: hit, by: "FORNECEDOR" };
  }
  const norm = normalizeText(item.name);
  if (norm) {
    const hits = products.filter((p) => normalizeText(p.name) === norm);
    if (hits.length === 1) return { product: hits[0], by: "NOME" };
  }
  return null;
}

function toPreviewItem(
  products: ProductLite[],
  item: {
    name: string;
    supplierCode: string;
    barcode: string;
    ncm: string;
    cest?: string;
    gtinTax?: string;
    taxUnit?: string;
    origin?: number;
    unit: string;
    qty: number;
    costPrice: number;
  },
  supplierDoc: string
): ImportPreviewItem {
  const match = matchProduct(products, item, supplierDoc);
  return {
    ...item,
    productId: match?.product.id ?? null,
    matchedBy: match?.by ?? null,
    existingName: match?.product.name ?? null,
    existingStock: match?.product.stock ?? null,
    existingSalePrice: match?.product.salePrice ?? null,
  };
}

// ---------------------------------------------------------------- NF-e XML

export async function previewNfeImport(formData: FormData) {
  await currentUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Selecione o arquivo XML da NF-e." };
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return { ok: false as const, error: "Arquivo grande demais (máx. 10 MB). Confira se é o XML da NF-e." };
  }
  if (/\.pdf$/i.test(file.name) || file.type.includes("pdf")) {
    return {
      ok: false as const,
      error:
        "O PDF (DANFE) não traz os dados estruturados dos produtos. Envie o arquivo XML da NF-e — ele vem junto do DANFE no e-mail do fornecedor.",
    };
  }
  const text = Buffer.from(await file.arrayBuffer()).toString("utf8");
  const parsed = parseNfe(text);
  if (!parsed.ok) return { ok: false as const, error: parsed.error };
  const nfe = parsed.data;

  if (nfe.key) {
    const already = await prisma.stockImport.findUnique({ where: { nfeKey: nfe.key } });
    if (already) {
      return {
        ok: false as const,
        error: `Essa nota já foi importada em ${dateTime(already.createdAt)} (NF-e ${already.invoiceNumber || nfe.number} de ${already.supplierName || nfe.supplierName}). Nada foi alterado, para não duplicar o estoque.`,
      };
    }
  }

  const products = await loadProducts();
  // Emitente da nota: já é fornecedor cadastrado (mesmo CNPJ/CPF)?
  const suppliers = await prisma.supplier.findMany({ select: { id: true, name: true, document: true } });
  const existingSupplier =
    suppliers.find(
      (sup) => nfe.supplierDoc && (sup.document || "").replace(/\D/g, "") === nfe.supplierDoc
    ) ?? null;
  return {
    ok: true as const,
    nfe: {
      existingSupplier: existingSupplier
        ? { id: existingSupplier.id, name: existingSupplier.name }
        : null,
      key: nfe.key,
      number: nfe.number,
      series: nfe.series,
      issuedAt: nfe.issuedAt,
      supplierName: nfe.supplierName,
      supplierDoc: nfe.supplierDoc,
      totalValue: nfe.totalValue,
      items: nfe.items.map((item) => toPreviewItem(products, item, nfe.supplierDoc)),
    },
  };
}

export type ConfirmNfeItem = {
  productId: string | null;
  name: string;
  supplierCode: string;
  barcode: string;
  ncm: string;
  cest?: string;
  gtinTax?: string;
  taxUnit?: string;
  origin?: number;
  unit?: string;
  qty: number;
  costPrice: number;
  salePrice: number;
};

export async function confirmNfeImport(input: {
  key: string;
  number: string;
  supplierName: string;
  supplierDoc: string;
  totalValue: number;
  items: ConfirmNfeItem[];
  /** Cadastrar o emitente como fornecedor (se ainda não for). Padrão: sim. */
  registerSupplier?: boolean;
}) {
  const user = await currentUser();
  const items = (input.items || []).filter((i) => i.name?.trim());
  if (items.length === 0) return { ok: false as const, error: "Nenhum item para importar." };
  if (items.length > MAX_IMPORT_ITEMS) {
    return { ok: false as const, error: `Itens demais para importar de uma vez (máx. ${MAX_IMPORT_ITEMS}). Divida a importação.` };
  }
  for (const i of items) {
    if (!(i.qty >= 0) || !(i.costPrice >= 0) || !(i.salePrice >= 0)) {
      return { ok: false as const, error: `Valores inválidos no item "${i.name}".` };
    }
  }
  if (input.key) {
    const already = await prisma.stockImport.findUnique({ where: { nfeKey: input.key } });
    if (already) {
      return {
        ok: false as const,
        error: `Essa nota já foi importada em ${dateTime(already.createdAt)}. Nada foi alterado.`,
      };
    }
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Fornecedor (emitente da nota): reaproveita pelo CNPJ/CPF; só
      // cadastra novo se a pessoa deixou a opção marcada na conferência.
      let supplierId: string | null = null;
      let supplierCreated = false;
      if (input.supplierName) {
        const suppliers = await tx.supplier.findMany();
        const found = suppliers.find(
          (s) => input.supplierDoc && (s.document || "").replace(/\D/g, "") === input.supplierDoc
        );
        if (found) {
          supplierId = found.id;
        } else if (input.registerSupplier !== false) {
          supplierId = (
            await tx.supplier.create({
              data: { name: input.supplierName.slice(0, 180), document: input.supplierDoc || null },
            })
          ).id;
          supplierCreated = true;
        }
      }

      const usedSkus = new Set((await tx.product.findMany({ select: { sku: true } })).map((p) => p.sku));
      const uniqueSku = (base: string) => {
        const clean = (base || "PROD").replace(/\s+/g, "-").slice(0, 40) || "PROD";
        let sku = clean;
        let n = 2;
        while (usedSkus.has(sku)) sku = `${clean}-${n++}`;
        usedSkus.add(sku);
        return sku;
      };

      let created = 0;
      let updated = 0;
      for (const item of items) {
        const existing = item.productId
          ? await tx.product.findUnique({ where: { id: item.productId } })
          : null;
        if (existing) {
          await tx.product.update({
            where: { id: existing.id },
            data: {
              stock: { increment: item.qty },
              costPrice: item.costPrice,
              salePrice: item.salePrice,
              barcode: existing.barcode || validEan(item.barcode) || null,
              supplierCode: existing.supplierCode || item.supplierCode || null,
              ncm: existing.ncm || item.ncm || null,
              cest: existing.cest || item.cest || null,
              gtinTax: existing.gtinTax || validEan(item.gtinTax || "") || null,
              taxUnit: existing.taxUnit || item.taxUnit || null,
              origin: existing.origin ?? item.origin ?? 0,
              supplierId: existing.supplierId || supplierId,
              active: true,
            },
          });
          if (item.qty > 0) {
            await tx.stockMovement.create({
              data: {
                productId: existing.id,
                type: "ENTRADA",
                qty: item.qty,
                reason: `Importação NF-e ${input.number || ""}`.trim(),
                userId: user.id,
              },
            });
          }
          updated += 1;
        } else {
          const p = await tx.product.create({
            data: {
              sku: uniqueSku(item.supplierCode || item.barcode),
              name: item.name.trim().slice(0, 180),
              category: "PECA",
              ncm: item.ncm || null,
              cest: item.cest || null,
              gtinTax: validEan(item.gtinTax || "") || null,
              taxUnit: item.taxUnit || null,
              origin: item.origin ?? 0,
              unit: item.unit || "UN",
              barcode: validEan(item.barcode) || null,
              supplierCode: item.supplierCode || null,
              costPrice: item.costPrice,
              salePrice: item.salePrice,
              stock: item.qty,
              minStock: 1,
              supplierId,
              active: true,
            },
          });
          if (item.qty > 0) {
            await tx.stockMovement.create({
              data: {
                productId: p.id,
                type: "ENTRADA",
                qty: item.qty,
                reason: `Importação NF-e ${input.number || ""}`.trim(),
                userId: user.id,
              },
            });
          }
          created += 1;
        }
      }

      await tx.stockImport.create({
        data: {
          kind: "NFE",
          nfeKey: input.key || null,
          supplierName: input.supplierName || null,
          supplierDoc: input.supplierDoc || null,
          invoiceNumber: input.number || null,
          itemCount: items.length,
          totalValue: input.totalValue || 0,
          userId: user.id,
        },
      });
      return { created, updated, supplierCreated };
    });
    revalidatePath("/estoque");
    return { ok: true as const, ...result };
  } catch (err) {
    console.error("confirmNfeImport", err);
    return {
      ok: false as const,
      error: "Não foi possível gravar a importação. Nada foi alterado — tente de novo.",
    };
  }
}

// ------------------------------------------------------------- Planilha

export type SheetPreviewItem = ImportPreviewItem & {
  line: number;
  sku: string;
  category: string;
  sheetSalePrice: number | null;
  errors: string[];
};

export async function previewSpreadsheetImport(formData: FormData) {
  await currentUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false as const, error: "Selecione a planilha (.xlsx ou .csv)." };
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false as const,
      error: "Planilha grande demais (máx. 10 MB). Divida em arquivos menores e importe um por vez.",
    };
  }
  const buf = Buffer.from(await file.arrayBuffer());
  let rawRows: unknown[][];
  try {
    if (/\.xlsx$/i.test(file.name)) {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      if (!ws) return { ok: false as const, error: "A planilha não tem nenhuma aba com dados." };
      // Teto de linhas antes de materializar: xlsx pequeno pode
      // descompactar para milhões de linhas e travar o programa.
      if (ws.rowCount > MAX_IMPORT_ROWS + 1) {
        return {
          ok: false as const,
          error: `Planilha com linhas demais (máx. ${MAX_IMPORT_ROWS} produtos por importação). Divida em arquivos menores.`,
        };
      }
      rawRows = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        const values = Array.isArray(row.values) ? row.values.slice(1) : [];
        rawRows.push(
          values.map((v) => {
            if (v === null || v === undefined) return "";
            if (typeof v === "object") {
              const o = v as unknown as Record<string, unknown>;
              if (Array.isArray(o.richText))
                return o.richText.map((t) => (t as { text?: string }).text || "").join("");
              if ("result" in o) return o.result as string | number;
              if ("text" in o) return o.text as string;
              if (v instanceof Date) return v.toISOString();
              return String(v);
            }
            return v;
          })
        );
      });
    } else if (/\.(csv|txt)$/i.test(file.name) || file.type.includes("csv")) {
      rawRows = parseCsv(buf.toString("utf8"));
    } else {
      return {
        ok: false as const,
        error: "Formato não reconhecido. Envie uma planilha .xlsx (Excel) ou .csv.",
      };
    }
  } catch (err) {
    console.error("previewSpreadsheetImport", err);
    return {
      ok: false as const,
      error: "Não deu para ler essa planilha. Confira se o arquivo é um .xlsx ou .csv válido.",
    };
  }

  if (rawRows.length > MAX_IMPORT_ROWS + 1) {
    return {
      ok: false as const,
      error: `Planilha com linhas demais (máx. ${MAX_IMPORT_ROWS} produtos por importação). Divida em arquivos menores.`,
    };
  }
  const parsed = rowsToSheetRows(rawRows);
  if (!parsed.ok) return { ok: false as const, error: parsed.error };

  const products = await loadProducts();
  const items: SheetPreviewItem[] = parsed.rows.map((row) => {
    const preview = toPreviewItem(
      products,
      {
        name: row.name,
        supplierCode: "",
        barcode: row.barcode,
        ncm: "",
        unit: "UN",
        qty: row.qty ?? 0,
        costPrice: row.costPrice ?? 0,
      },
      ""
    );
    return {
      ...preview,
      line: row.line,
      sku: row.sku,
      category: row.category,
      sheetSalePrice: row.salePrice,
      errors: row.errors,
    };
  });
  return { ok: true as const, items };
}

export type ConfirmSheetItem = {
  productId: string | null;
  sku: string;
  name: string;
  barcode: string;
  category: string;
  qty: number;
  costPrice: number | null;
  salePrice: number | null;
};

export async function confirmSpreadsheetImport(itemsInput: ConfirmSheetItem[]) {
  const user = await currentUser();
  const items = (itemsInput || []).filter((i) => i.name?.trim());
  if (items.length === 0) return { ok: false as const, error: "Nenhum item válido para importar." };
  if (items.length > MAX_IMPORT_ITEMS) {
    return { ok: false as const, error: `Itens demais para importar de uma vez (máx. ${MAX_IMPORT_ITEMS}). Divida a planilha.` };
  }
  for (const i of items) {
    if (!(i.qty >= 0) || (i.costPrice !== null && !(i.costPrice >= 0)) || (i.salePrice !== null && !(i.salePrice >= 0))) {
      return { ok: false as const, error: `Valores inválidos no item "${i.name}".` };
    }
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const usedSkus = new Set((await tx.product.findMany({ select: { sku: true } })).map((p) => p.sku));
      const uniqueSku = (base: string) => {
        const clean = (base || "PROD").replace(/\s+/g, "-").slice(0, 40) || "PROD";
        let sku = clean;
        let n = 2;
        while (usedSkus.has(sku)) sku = `${clean}-${n++}`;
        usedSkus.add(sku);
        return sku;
      };

      let created = 0;
      let updated = 0;
      for (const item of items) {
        const existing = item.productId
          ? await tx.product.findUnique({ where: { id: item.productId } })
          : null;
        if (existing) {
          await tx.product.update({
            where: { id: existing.id },
            data: {
              stock: { increment: item.qty },
              costPrice: item.costPrice ?? existing.costPrice,
              salePrice: item.salePrice ?? existing.salePrice,
              barcode: existing.barcode || validEan(item.barcode) || null,
              active: true,
            },
          });
          if (item.qty > 0) {
            await tx.stockMovement.create({
              data: {
                productId: existing.id,
                type: "ENTRADA",
                qty: item.qty,
                reason: "Importação de planilha",
                userId: user.id,
              },
            });
          }
          updated += 1;
        } else {
          const p = await tx.product.create({
            data: {
              sku: uniqueSku(item.sku || item.barcode),
              name: item.name.trim().slice(0, 180),
              category: item.category || "PECA",
              barcode: validEan(item.barcode) || null,
              costPrice: item.costPrice ?? 0,
              salePrice: item.salePrice ?? 0,
              stock: item.qty,
              minStock: 1,
              active: true,
            },
          });
          if (item.qty > 0) {
            await tx.stockMovement.create({
              data: {
                productId: p.id,
                type: "ENTRADA",
                qty: item.qty,
                reason: "Importação de planilha",
                userId: user.id,
              },
            });
          }
          created += 1;
        }
      }

      await tx.stockImport.create({
        data: { kind: "PLANILHA", itemCount: items.length, userId: user.id },
      });
      return { created, updated };
    });
    revalidatePath("/estoque");
    return { ok: true as const, ...result };
  } catch (err) {
    console.error("confirmSpreadsheetImport", err);
    return {
      ok: false as const,
      error: "Não foi possível gravar a importação. Nada foi alterado — tente de novo.",
    };
  }
}
