import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildInventoryPdf } from "@/lib/pdf";
import { NextResponse } from "next/server";

const CATEGORIES: Record<string, string> = {
  PECA: "Peça",
  ACESSORIO: "Acessório",
  INSUMO: "Insumo",
};

function stamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function buildWorkbook(template: boolean) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(template ? "Modelo de estoque" : "Estoque");
  const headers = [
    "SKU",
    "Nome",
    "Código de barras",
    "Categoria",
    "Estoque",
    "Custo",
    "Preço de venda",
  ];
  ws.addRow(headers);
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D1220" } };
  ws.columns = [
    { width: 16 },
    { width: 48 },
    { width: 20 },
    { width: 14 },
    { width: 12 },
    { width: 14 },
    { width: 16 },
  ];
  ws.autoFilter = { from: "A1", to: "G1" };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  if (template) {
    ws.addRow(["EXEMPLO-1", "EXEMPLO — apague esta linha (tela iPhone 11)", "7891234567895", "Peça", 5, 210.0, 349.9]);
    ws.addRow(["EXEMPLO-2", "EXEMPLO — apague esta linha (capa transparente)", "", "Acessório", 20, 8.5, 29.9]);
  } else {
    const products = await prisma.product.findMany({
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
    for (const p of products) {
      ws.addRow([
        p.sku,
        p.name,
        p.barcode || "",
        CATEGORIES[p.category] || p.category,
        p.stock,
        p.costPrice,
        p.salePrice,
      ]);
    }
  }
  for (let r = 2; r <= ws.rowCount; r++) {
    ws.getCell(r, 6).numFmt = '"R$" #,##0.00';
    ws.getCell(r, 7).numFmt = '"R$" #,##0.00';
    // Código de barras como texto, para o Excel não comer zeros à esquerda.
    ws.getCell(r, 3).numFmt = "@";
  }
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const formato = new URL(req.url).searchParams.get("formato") || "xlsx";

  if (formato === "pdf") {
    const bytes = await buildInventoryPdf();
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="inventario-estoque-${stamp()}.pdf"`,
      },
    });
  }

  const template = formato === "modelo";
  const buffer = await buildWorkbook(template);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${
        template ? "modelo-estoque-assistec" : `estoque-${stamp()}`
      }.xlsx"`,
    },
  });
}
