"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { currentUser } from "./helpers";
import { looksLikeXml, parseNfeXml, type NfeItem } from "@/lib/nfe";

function skuFrom(item: NfeItem, i: number) {
  const base = (item.sku || item.barcode || `NF-${i + 1}`).slice(0, 40);
  return base || `NF-${i + 1}`;
}

async function upsertFromItems(items: NfeItem[], userId: string) {
  let created = 0;
  let updated = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const sku = skuFrom(item, i);
    const existing =
      (item.barcode
        ? await prisma.product.findFirst({ where: { barcode: item.barcode } })
        : null) || (await prisma.product.findUnique({ where: { sku } }));
    if (existing) {
      await prisma.product.update({
        where: { id: existing.id },
        data: {
          stock: { increment: item.qty || 0 },
          costPrice: item.costPrice || existing.costPrice,
          ncm: item.ncm || existing.ncm,
          barcode: item.barcode || existing.barcode,
        },
      });
      if (item.qty > 0) {
        await prisma.stockMovement.create({
          data: {
            productId: existing.id,
            type: "ENTRADA",
            qty: item.qty,
            reason: "Importação NF-e",
            userId,
          },
        });
      }
      updated += 1;
    } else {
      const p = await prisma.product.create({
        data: {
          sku,
          name: item.name.slice(0, 180),
          category: "PECA",
          ncm: item.ncm || null,
          barcode: item.barcode || null,
          costPrice: item.costPrice,
          salePrice: item.costPrice > 0 ? Math.round(item.costPrice * 1.5 * 100) / 100 : 0,
          stock: item.qty || 0,
          minStock: 1,
          active: true,
        },
      });
      if (item.qty > 0) {
        await prisma.stockMovement.create({
          data: {
            productId: p.id,
            type: "ENTRADA",
            qty: item.qty,
            reason: "Importação NF-e",
            userId,
          },
        });
      }
      created += 1;
    }
  }
  return { created, updated };
}

export async function importNfeFile(formData: FormData) {
  const user = await currentUser();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Envie o XML ou PDF da nota.");
  const buf = Buffer.from(await file.arrayBuffer());
  let text = "";
  const name = file.name.toLowerCase();
  if (name.endsWith(".xml") || file.type.includes("xml")) {
    text = buf.toString("utf8");
  } else {
    text = buf.toString("utf8");
    if (!looksLikeXml(text)) {
      try {
        const { extractText } = await import("unpdf");
        const res = await extractText(new Uint8Array(buf));
        text = Array.isArray(res.text) ? res.text.join("\n") : String(res.text || "");
      } catch {
        throw new Error("Não deu para ler o PDF. Envie o XML da NF-e (arquivo .xml da nota).");
      }
    }
  }
  if (!looksLikeXml(text) && !parseNfeXml(text).length) {
    throw new Error("Não encontramos itens de NF-e. Prefira o arquivo XML da nota.");
  }
  const items = parseNfeXml(text);
  if (items.length === 0) throw new Error("Nenhum produto na nota.");
  const result = await upsertFromItems(items, user.id);
  revalidatePath("/estoque");
  return result;
}
