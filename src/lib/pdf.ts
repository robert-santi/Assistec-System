import { PDFDocument, rgb, StandardFonts, type PDFImage, type PDFPage } from "pdf-lib";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@/lib/prisma";
import { money, documentBr, phone, dateTime, dateOnly } from "@/lib/format";
import { OS_STATUS, type OsStatus } from "@/lib/constants";

const ink = rgb(0.05, 0.07, 0.13);
const muted = rgb(0.42, 0.39, 0.34);
const brass = rgb(0.169, 0.561, 1);
const line = rgb(0.82, 0.78, 0.7);
const paper = rgb(0.97, 0.95, 0.91);

type Settings = Awaited<ReturnType<typeof loadSettings>>;

/** Logo do Assistec System para o cabeçalho dos PDFs (null se não achar o arquivo). */
async function loadLogo(doc: PDFDocument): Promise<PDFImage | null> {
  const candidates = [
    join(process.cwd(), "public", "icon.png"),
    join(process.cwd(), ".next", "standalone", "public", "icon.png"),
  ];
  for (const file of candidates) {
    if (existsSync(file)) {
      try {
        return await doc.embedPng(readFileSync(file));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Desenha a logo no cabeçalho escuro; retorna o x onde o texto da loja começa. */
function drawLogo(page: PDFPage, logo: PDFImage | null, height: number, size = 48) {
  if (!logo) return 36;
  page.drawImage(logo, { x: 36, y: height - 24 - size, width: size, height: size });
  return 36 + size + 12;
}


async function loadSettings() {
  return (
    (await prisma.settings.findUnique({ where: { id: "main" } })) ?? {
      companyName: "Assistec System",
      tradeName: "Assistec System",
      document: "",
      ie: "",
      im: "",
      phone: "",
      email: "",
      website: "",
      zip: "",
      street: "",
      number: "",
      complement: "",
      neighborhood: "",
      city: "",
      state: "",
      pixKey: "",
      osTerms: "",
    }
  );
}

/** Valor limpo para impressão: placeholders herdados contam como vazio. */
function clean(value: string | null | undefined) {
  const v = (value || "").trim();
  if (!v || v === "—" || v === "Delivery e atendimento no local") return "";
  if (v === "contato@assistecsystem.com.br" || v === "assistecsystem.netlify.app") return "";
  return v;
}

function tradeUpper(s: Settings) {
  return (clean(s.tradeName) || "Assistec System").toUpperCase();
}

/** Linha CNPJ/IE/telefone/email só com as partes preenchidas ("" se nenhuma). */
function companyLine(s: Settings) {
  return [
    clean(s.document) ? `CNPJ ${s.document}` : "",
    clean(s.ie) ? `IE ${s.ie}` : "",
    clean(s.phone) ? phone(s.phone) : "",
    clean(s.email),
  ]
    .filter(Boolean)
    .join("  ·  ");
}

/** Endereço só com as partes preenchidas ("" se nenhuma). */
function addr(s: Settings) {
  const street = [clean(s.street), clean(s.number)].filter(Boolean).join(", ");
  const cityState = clean(s.city)
    ? [clean(s.city), clean(s.state)].filter(Boolean).join("/")
    : "";
  return [
    street,
    clean(s.complement),
    clean(s.neighborhood),
    cityState,
    clean(s.zip) ? `CEP ${s.zip}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type PrintFormat = "a4" | "80" | "58";
export function parsePrintFormat(v: string | null): PrintFormat {
  return v === "80" || v === "58" ? v : "a4";
}

export async function buildOsPdf(id: string, format: PrintFormat = "a4") {
  if (format !== "a4") return buildOsReceipt(id, Number(format));
  const os = await prisma.workOrder.findUnique({
    where: { id },
    include: {
      customer: true,
      device: true,
      technician: true,
      items: true,
      payments: true,
    },
  });
  if (!os) throw new Error("OS não encontrada");
  const s = await loadSettings();
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  let y = height - 36;

  page.drawRectangle({ x: 0, y: height - 92, width, height: 92, color: rgb(0.05, 0.07, 0.13) });
  page.drawRectangle({ x: 0, y: height - 96, width, height: 4, color: brass });
  const logoX = drawLogo(page, await loadLogo(doc), height);
  page.drawText(tradeUpper(s), {
    x: logoX,
    y: height - 52,
    size: 16,
    font: bold,
    color: rgb(0.169, 0.561, 1),
  });
  page.drawText("ORDEM DE SERVICO", {
    x: width - 200,
    y: height - 44,
    size: 11,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText(os.number, {
    x: width - 200,
    y: height - 62,
    size: 14,
    font: bold,
    color: rgb(0.169, 0.561, 1),
  });
  page.drawText(dateTime(os.createdAt), {
    x: width - 200,
    y: height - 76,
    size: 8,
    font,
    color: rgb(0.75, 0.73, 0.68),
  });

  y = height - 118;
  const write = (text: string, x: number, size = 9, b = false, c = ink) => {
    page.drawText(text.slice(0, 110), { x, y, size, font: b ? bold : font, color: c });
  };

  write(clean(s.companyName) || clean(s.tradeName) || "Assistec System", 36, 10, true);
  const compLine = companyLine(s);
  if (compLine) {
    y -= 13;
    write(compLine, 36, 8, false, muted);
  }
  const addrLine = addr(s);
  if (addrLine) {
    y -= 12;
    write(addrLine, 36, 8, false, muted);
  }

  y -= 18;
  page.drawLine({ start: { x: 36, y }, end: { x: width - 36, y }, thickness: 0.6, color: line });
  y -= 18;
  write("CLIENTE", 36, 8, true, brass);
  y -= 14;
  write(os.customer.name, 36, 11, true);
  const custLine = [
    os.customer.document ? `Doc. ${documentBr(os.customer.document)}` : "",
    os.customer.phone ? phone(os.customer.phone) : "",
    os.customer.email || "",
  ]
    .filter(Boolean)
    .join("  ·  ");
  if (custLine) {
    y -= 13;
    write(custLine, 36, 8, false, muted);
  }
  y -= 12;
  const caddr = [os.customer.street, os.customer.number, os.customer.neighborhood, os.customer.city, os.customer.state]
    .filter(Boolean)
    .join(" · ");
  if (caddr) {
    write(caddr, 36, 8, false, muted);
    y -= 12;
  }

  y -= 8;
  write("EQUIPAMENTO", 36, 8, true, brass);
  y -= 14;
  write(`${os.device.brand} ${os.device.model}  ·  ${os.device.type}${os.device.color ? " · " + os.device.color : ""}`, 36, 10, true);
  y -= 13;
  write(
    `IMEI ${os.device.imei || "—"}  ·  S/N ${os.device.serialNumber || "—"}  ·  ${os.device.storage || ""} ${os.device.ram || ""}`,
    36,
    8,
    false,
    muted
  );
  y -= 12;
  write(`Acessorios recebidos: ${os.accessoriesIn || "nao informados"}`, 36, 8, false, muted);

  y -= 18;
  write("DEFEITO RELATADO", 36, 8, true, brass);
  y -= 14;
  wrap(os.reportedIssue, 36, 9);

  if (os.diagnosis) {
    y -= 8;
    write("DIAGNOSTICO", 36, 8, true, brass);
    y -= 14;
    wrap(os.diagnosis, 36, 9);
  }
  if (os.solution) {
    y -= 8;
    write("SOLUCAO / SERVICO", 36, 8, true, brass);
    y -= 14;
    wrap(os.solution, 36, 9);
  }

  y -= 10;
  write("ITENS", 36, 8, true, brass);
  y -= 8;
  page.drawRectangle({ x: 36, y: y - 16, width: width - 72, height: 18, color: rgb(0.05, 0.07, 0.13) });
  page.drawText("Tipo", { x: 42, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Descricao", { x: 90, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Qtd", { x: 360, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Unit.", { x: 400, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Total", { x: 490, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  y -= 28;
  for (const item of os.items) {
    page.drawText(item.type === "PECA" ? "Peca" : "Serv.", { x: 42, y, size: 8, font, color: ink });
    page.drawText(item.description.slice(0, 48), { x: 90, y, size: 8, font, color: ink });
    page.drawText(String(item.qty), { x: 360, y, size: 8, font, color: ink });
    page.drawText(money(item.unitPrice), { x: 400, y, size: 8, font, color: ink });
    page.drawText(money(item.qty * item.unitPrice), { x: 490, y, size: 8, font, color: ink });
    y -= 14;
  }

  y -= 10;
  const st = OS_STATUS[os.status as OsStatus]?.label || os.status;
  write(`Status: ${st}   ·   Tecnico: ${os.technician?.name || "a definir"}   ·   Garantia: ${os.warrantyDays} dias`, 36, 8, false, muted);
  y -= 22;
  page.drawText(`Servicos  ${money(os.laborTotal)}`, { x: 360, y, size: 9, font, color: ink });
  y -= 13;
  page.drawText(`Pecas  ${money(os.partsTotal)}`, { x: 360, y, size: 9, font, color: ink });
  y -= 13;
  page.drawText(`Desconto  ${money(os.discount)}`, { x: 360, y, size: 9, font, color: ink });
  y -= 16;
  page.drawText(`TOTAL  ${money(os.total)}`, { x: 360, y, size: 12, font: bold, color: ink });
  y -= 13;
  const paid = os.payments.filter((p) => p.status === "PAGO").reduce((a, p) => a + p.amount, 0);
  page.drawText(`Pago ${money(paid)}  ·  Saldo ${money(os.total - paid)}`, { x: 360, y, size: 8, font, color: muted });

  y -= 36;
  page.drawLine({ start: { x: 36, y }, end: { x: width - 36, y }, thickness: 0.6, color: line });
  y -= 16;
  write("TERMOS", 36, 8, true, brass);
  y -= 12;
  wrap(s.osTerms || "", 36, 7, muted);

  y -= 28;
  page.drawLine({ start: { x: 50, y }, end: { x: 250, y }, thickness: 0.7, color: ink });
  page.drawLine({ start: { x: 345, y }, end: { x: 545, y }, thickness: 0.7, color: ink });
  y -= 12;
  page.drawText("Assinatura do cliente", { x: 80, y, size: 8, font, color: muted });
  page.drawText("Assinatura da oficina", { x: 385, y, size: 8, font, color: muted });

  if (clean(s.pixKey)) {
    y -= 22;
    page.drawText(`PIX: ${s.pixKey}   ·   Via da oficina / cliente`, { x: 36, y, size: 8, font, color: muted });
  }

  function wrap(text: string, x: number, size: number, c = ink) {
    const max = 90;
    const words = text.split(/\s+/);
    let lineStr = "";
    for (const w of words) {
      const next = lineStr ? `${lineStr} ${w}` : w;
      if (next.length > max) {
        page.drawText(lineStr, { x, y, size, font, color: c });
        y -= size + 4;
        lineStr = w;
      } else lineStr = next;
    }
    if (lineStr) {
      page.drawText(lineStr.slice(0, 110), { x, y, size, font, color: c });
      y -= size + 4;
    }
  }

  void paper;
  return doc.save();
}

export async function buildInvoicePdf(id: string, format: PrintFormat = "a4") {
  if (format !== "a4") return buildInvoiceReceipt(id, Number(format));
  const inv = await prisma.invoice.findUnique({
    where: { id },
    include: { customer: true, items: true, workOrder: true, payments: true },
  });
  if (!inv) throw new Error("Nota nao encontrada");
  const s = await loadSettings();
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();

  page.drawRectangle({ x: 0, y: height - 100, width, height: 100, color: rgb(0.05, 0.07, 0.13) });
  page.drawRectangle({ x: 0, y: height - 104, width, height: 4, color: brass });
  const logoX = drawLogo(page, await loadLogo(doc), height, 56);
  page.drawText(tradeUpper(s), { x: logoX, y: height - 42, size: 16, font: bold, color: rgb(0.169, 0.561, 1) });
  const invLines = [
    clean(s.companyName) && clean(s.companyName) !== clean(s.tradeName) ? clean(s.companyName) : "",
    clean(s.document) ? `CNPJ ${s.document}` : "",
    addr(s),
  ].filter(Boolean);
  invLines.forEach((lineText, i) => {
    page.drawText(lineText.slice(0, 80), {
      x: logoX,
      y: height - 58 - i * 12,
      size: i === 2 ? 7 : 8,
      font,
      color: rgb(0.75, 0.73, 0.68),
    });
  });

  const title =
    inv.type === "RECIBO" ? "RECIBO" : inv.type === "VENDA" ? "NOTA DE VENDA" : "NOTA DE SERVICO";
  page.drawText(title, { x: width - 210, y: height - 48, size: 12, font: bold, color: rgb(1, 1, 1) });
  page.drawText(inv.number, { x: width - 210, y: height - 66, size: 14, font: bold, color: rgb(0.169, 0.561, 1) });
  page.drawText(inv.issuedAt ? dateOnly(inv.issuedAt) : dateOnly(inv.createdAt), {
    x: width - 210,
    y: height - 80,
    size: 8,
    font,
    color: rgb(0.75, 0.73, 0.68),
  });

  let y = height - 130;
  page.drawText("TOMADOR / DESTINATARIO", { x: 36, y, size: 8, font: bold, color: brass });
  y -= 14;
  page.drawText(inv.customer.name, { x: 36, y, size: 11, font: bold, color: ink });
  y -= 13;
  page.drawText(
    `Doc. ${documentBr(inv.customer.document)}  ·  ${phone(inv.customer.phone)}  ·  ${inv.customer.email || ""}`,
    { x: 36, y, size: 8, font, color: muted }
  );
  y -= 12;
  if (inv.workOrder) {
    page.drawText(`Referente a ${inv.workOrder.number}`, { x: 36, y, size: 8, font, color: muted });
    y -= 12;
  }

  y -= 10;
  page.drawRectangle({ x: 36, y: y - 16, width: width - 72, height: 18, color: rgb(0.05, 0.07, 0.13) });
  page.drawText("Descricao", { x: 42, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Qtd", { x: 360, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Unitario", { x: 410, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Total", { x: 500, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  y -= 30;
  for (const item of inv.items) {
    page.drawText(item.description.slice(0, 55), { x: 42, y, size: 9, font, color: ink });
    page.drawText(String(item.qty), { x: 360, y, size: 9, font, color: ink });
    page.drawText(money(item.unitPrice), { x: 410, y, size: 9, font, color: ink });
    page.drawText(money(item.qty * item.unitPrice), { x: 500, y, size: 9, font, color: ink });
    y -= 16;
  }

  y -= 16;
  page.drawText(`Subtotal  ${money(inv.subtotal)}`, { x: 380, y, size: 9, font, color: ink });
  y -= 13;
  page.drawText(`Desconto  ${money(inv.discount)}`, { x: 380, y, size: 9, font, color: ink });
  y -= 13;
  page.drawText(`Impostos  ${money(inv.tax)}`, { x: 380, y, size: 9, font, color: ink });
  y -= 18;
  page.drawText(`TOTAL  ${money(inv.total)}`, { x: 380, y, size: 13, font: bold, color: ink });
  y -= 16;
  const paid = inv.payments.filter((p) => p.status === "PAGO").reduce((a, p) => a + p.amount, 0);
  page.drawText(`Pago ${money(paid)}  ·  Status ${inv.status}`, { x: 380, y, size: 8, font, color: muted });

  y -= 40;
  page.drawLine({ start: { x: 36, y }, end: { x: width - 36, y }, thickness: 0.6, color: line });
  y -= 16;
  page.drawText("Observacoes", { x: 36, y, size: 8, font: bold, color: brass });
  y -= 12;
  page.drawText((inv.notes || "Documento emitido pelo sistema Assistec System. Documento auxiliar de controle interno.").slice(0, 110), {
    x: 36,
    y,
    size: 8,
    font,
    color: muted,
  });
  if (clean(s.pixKey)) {
    y -= 28;
    page.drawText(`Chave PIX: ${s.pixKey}`, { x: 36, y, size: 9, font: bold, color: ink });
  }
  y -= 40;
  page.drawLine({ start: { x: 180, y }, end: { x: 415, y }, thickness: 0.7, color: ink });
  y -= 12;
  page.drawText("Assinatura / carimbo", { x: 245, y, size: 8, font, color: muted });

  return doc.save();
}

export async function buildQuotePdf(id: string, format: PrintFormat = "a4") {
  if (format !== "a4") return buildQuoteReceipt(id, Number(format));
  const q = await prisma.quote.findUnique({
    where: { id },
    include: { customer: true, device: true, items: true },
  });
  if (!q) throw new Error("Orcamento nao encontrado");
  const s = await loadSettings();
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();

  page.drawRectangle({ x: 0, y: height - 92, width, height: 92, color: rgb(0.05, 0.07, 0.13) });
  page.drawRectangle({ x: 0, y: height - 96, width, height: 4, color: brass });
  const logoX = drawLogo(page, await loadLogo(doc), height);
  page.drawText(tradeUpper(s), { x: logoX, y: height - 52, size: 16, font: bold, color: rgb(0.169, 0.561, 1) });
  page.drawText("ORCAMENTO", { x: width - 180, y: height - 44, size: 12, font: bold, color: rgb(1, 1, 1) });
  page.drawText(q.number, { x: width - 180, y: height - 62, size: 14, font: bold, color: rgb(0.169, 0.561, 1) });
  page.drawText(`Valido ate ${dateOnly(q.validUntil)}`, {
    x: width - 180,
    y: height - 76,
    size: 8,
    font,
    color: rgb(0.75, 0.73, 0.68),
  });

  let y = height - 124;
  page.drawText(clean(s.companyName) || clean(s.tradeName) || "Assistec System", { x: 36, y, size: 10, font: bold, color: ink });
  const qCompLine = [
    clean(s.document) ? `CNPJ ${s.document}` : "",
    clean(s.phone) ? phone(s.phone) : "",
  ]
    .filter(Boolean)
    .join("  ·  ");
  if (qCompLine) {
    y -= 13;
    page.drawText(qCompLine, { x: 36, y, size: 8, font, color: muted });
  }
  y -= 22;
  page.drawText("CLIENTE", { x: 36, y, size: 8, font: bold, color: brass });
  y -= 14;
  page.drawText(q.customer.name, { x: 36, y, size: 11, font: bold, color: ink });
  y -= 13;
  page.drawText(`${documentBr(q.customer.document)}  ·  ${phone(q.customer.phone)}`, { x: 36, y, size: 8, font, color: muted });
  if (q.device) {
    y -= 12;
    page.drawText(`Equipamento: ${q.device.brand} ${q.device.model}`, { x: 36, y, size: 8, font, color: muted });
  }
  y -= 22;
  page.drawRectangle({ x: 36, y: y - 16, width: width - 72, height: 18, color: rgb(0.05, 0.07, 0.13) });
  page.drawText("Item", { x: 42, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Qtd", { x: 360, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Unitario", { x: 410, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  page.drawText("Total", { x: 500, y: y - 11, size: 8, font: bold, color: rgb(1, 1, 1) });
  y -= 30;
  for (const item of q.items) {
    page.drawText(item.description.slice(0, 55), { x: 42, y, size: 9, font, color: ink });
    page.drawText(String(item.qty), { x: 360, y, size: 9, font, color: ink });
    page.drawText(money(item.unitPrice), { x: 410, y, size: 9, font, color: ink });
    page.drawText(money(item.qty * item.unitPrice), { x: 500, y, size: 9, font, color: ink });
    y -= 16;
  }
  y -= 18;
  page.drawText(`Desconto  ${money(q.discount)}`, { x: 380, y, size: 9, font, color: ink });
  y -= 16;
  page.drawText(`TOTAL  ${money(q.total)}`, { x: 380, y, size: 13, font: bold, color: ink });
  y -= 28;
  if (q.notes) {
    page.drawText("Observacoes", { x: 36, y, size: 8, font: bold, color: brass });
    y -= 12;
    page.drawText(q.notes.slice(0, 110), { x: 36, y, size: 8, font, color: muted });
    y -= 20;
  }
  if (clean(s.pixKey)) {
    page.drawText(`PIX: ${s.pixKey}`, { x: 36, y, size: 9, font: bold, color: ink });
    y -= 40;
  } else {
    y -= 16;
  }
  page.drawLine({ start: { x: 50, y }, end: { x: 250, y }, thickness: 0.7, color: ink });
  page.drawLine({ start: { x: 345, y }, end: { x: 545, y }, thickness: 0.7, color: ink });
  y -= 12;
  page.drawText("De acordo do cliente", { x: 85, y, size: 8, font, color: muted });
  page.drawText(clean(s.tradeName) || "Assistec System", { x: 400, y, size: 8, font, color: muted });
  return doc.save();
}

/** Remove caracteres fora do Latin-1 (fonte padrão do pdf-lib). */
function latin1(text: string) {
  return (text || "").replace(/[^\u0020-\u00FF]/g, "-");
}

/** PDF de inventário do estoque (paisagem, paginado, com totais). */
export async function buildInventoryPdf() {
  const [products, s] = await Promise.all([
    prisma.product.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    loadSettings(),
  ]);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89;
  const H = 595.28;
  const margin = 36;
  // x de cada coluna: SKU, Produto, Categoria, Código de barras, Estoque, Custo, Venda, Total em custo
  const cols = [margin, 125, 390, 480, 595, 655, 725, 800];
  const headers = ["SKU", "Produto", "Categoria", "Cód. barras", "Estoque", "Custo", "Venda", "Total custo"];
  const categories: Record<string, string> = {
    PECA: "Peça",
    ACESSORIO: "Acessório",
    INSUMO: "Insumo",
  };

  const logo = await loadLogo(doc);
  let page = doc.addPage([W, H]);
  let pageNo = 1;
  const header = () => {
    page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: rgb(0.05, 0.07, 0.13) });
    page.drawRectangle({ x: 0, y: H - 68, width: W, height: 4, color: brass });
    const logoX = drawLogo(page, logo, H, 40);
    page.drawText(latin1(tradeUpper(s)), { x: logoX, y: H - 40, size: 15, font: bold, color: brass });
    page.drawText("INVENTÁRIO DE ESTOQUE", { x: W - 300, y: H - 34, size: 12, font: bold, color: rgb(1, 1, 1) });
    page.drawText(`Gerado em ${dateTime(new Date())}  ·  página ${pageNo}`, {
      x: W - 300,
      y: H - 50,
      size: 8,
      font,
      color: rgb(0.75, 0.73, 0.68),
    });
    let y = H - 92;
    page.drawRectangle({ x: margin - 6, y: y - 4, width: W - margin * 2 + 12, height: 18, color: ink });
    headers.forEach((h, i) => {
      const right = i >= 4;
      const w = bold.widthOfTextAtSize(latin1(h), 8);
      page.drawText(latin1(h), {
        x: right ? cols[i] - w : cols[i],
        y,
        size: 8,
        font: bold,
        color: rgb(1, 1, 1),
      });
    });
    return y - 20;
  };

  let y = header();
  let totalCost = 0;
  let totalSale = 0;
  let totalQty = 0;
  const right = (text: string, x: number, size = 8, b = false, c = ink) => {
    const f = b ? bold : font;
    page.drawText(latin1(text), { x: x - f.widthOfTextAtSize(latin1(text), size), y, size, font: f, color: c });
  };

  for (const p of products) {
    if (y < margin + 30) {
      pageNo += 1;
      page = doc.addPage([W, H]);
      y = header();
    }
    const low = p.stock <= p.minStock;
    const rowColor = low ? rgb(0.75, 0.15, 0.15) : ink;
    page.drawText(latin1(p.sku).slice(0, 16), { x: cols[0], y, size: 8, font, color: muted });
    page.drawText(latin1(p.name).slice(0, 52), { x: cols[1], y, size: 8.5, font, color: ink });
    page.drawText(latin1(categories[p.category] || p.category), { x: cols[2], y, size: 8, font, color: muted });
    page.drawText(latin1(p.barcode || "—"), { x: cols[3], y, size: 8, font, color: muted });
    right(String(p.stock), cols[4], 8.5, low, rowColor);
    right(money(p.costPrice), cols[5]);
    right(money(p.salePrice), cols[6]);
    right(money(p.stock * p.costPrice), cols[7]);
    page.drawLine({
      start: { x: margin - 6, y: y - 5 },
      end: { x: W - margin + 6, y: y - 5 },
      thickness: 0.4,
      color: line,
    });
    totalCost += p.stock * p.costPrice;
    totalSale += p.stock * p.salePrice;
    totalQty += p.stock;
    y -= 16;
  }

  if (y < margin + 46) {
    pageNo += 1;
    page = doc.addPage([W, H]);
    y = header();
  }
  y -= 8;
  page.drawLine({ start: { x: margin - 6, y: y + 12 }, end: { x: W - margin + 6, y: y + 12 }, thickness: 0.8, color: ink });
  page.drawText(
    latin1(`${products.length} produtos  ·  ${totalQty} unidades em estoque`),
    { x: margin, y, size: 9, font: bold, color: ink }
  );
  right(`Potencial de venda ${money(totalSale)}`, cols[6], 9, true);
  right(money(totalCost), cols[7], 10, true);

  return doc.save();
}

// ---------------------------------------------------------------------------
// Cupom térmico 80mm / 58mm (pedido do Robert, 2026-12-20): impressoras de
// cupom fiscal. Página com largura exata do papel e altura pelo conteúdo,
// fonte legível, sem desperdício. Mesmo caminho serve OS, orçamento e nota.
// ---------------------------------------------------------------------------

type ReceiptLine =
  | { kind: "text"; text: string; size?: number; bold?: boolean; align?: "left" | "center" | "right" }
  | { kind: "pair"; left: string; right: string; size?: number; bold?: boolean }
  | { kind: "sep" }
  | { kind: "space"; h?: number };

const MM = 72 / 25.4;

async function renderReceipt(widthMm: number, lines: ReceiptLine[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = widthMm * MM;
  const margin = (widthMm >= 80 ? 4 : 3) * MM;
  const usable = W - margin * 2;
  const base = widthMm >= 80 ? 9 : 8;

  // Quebra cada linha na largura útil usando a métrica real da fonte.
  type Drawn =
    | { kind: "text"; text: string; size: number; bold: boolean; align: string; h: number }
    | { kind: "pair"; left: string; right: string; size: number; bold: boolean; h: number }
    | { kind: "sep"; h: number }
    | { kind: "space"; h: number };
  const drawn: Drawn[] = [];
  const wrapText = (text: string, size: number, b: boolean) => {
    const f = b ? bold : font;
    const out: string[] = [];
    for (const paragraph of latin1(text).split("\n")) {
      let cur = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > usable && cur) {
          out.push(cur);
          cur = word;
        } else cur = next;
      }
      if (cur) out.push(cur);
    }
    return out.length ? out : [""];
  };

  for (const line of lines) {
    if (line.kind === "sep") drawn.push({ kind: "sep", h: base + 4 });
    else if (line.kind === "space") drawn.push({ kind: "space", h: line.h ?? 6 });
    else if (line.kind === "pair") {
      const size = line.size ?? base;
      const b = !!line.bold;
      const rightW = (b ? bold : font).widthOfTextAtSize(latin1(line.right), size);
      const leftMax = usable - rightW - 6;
      // Esquerda quebra em várias linhas; o valor fica na última.
      const f = b ? bold : font;
      const words = latin1(line.left).split(/\s+/).filter(Boolean);
      const parts: string[] = [];
      let cur = "";
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > leftMax && cur) {
          parts.push(cur);
          cur = w;
        } else cur = next;
      }
      if (cur) parts.push(cur);
      parts.forEach((part, i) =>
        drawn.push({
          kind: "pair",
          left: part,
          right: i === parts.length - 1 ? line.right : "",
          size,
          bold: b,
          h: size + 3.5,
        })
      );
    } else {
      const size = line.size ?? base;
      for (const part of wrapText(line.text, size, !!line.bold)) {
        drawn.push({
          kind: "text",
          text: part,
          size,
          bold: !!line.bold,
          align: line.align || "left",
          h: size + 3.5,
        });
      }
    }
  }

  const height = drawn.reduce((a, d) => a + d.h, 0) + margin * 2 + 10;
  const page = doc.addPage([W, height]);
  let y = height - margin;
  for (const d of drawn) {
    y -= d.h;
    if (d.kind === "sep") {
      const dash = "- ".repeat(Math.floor(usable / font.widthOfTextAtSize("- ", base)));
      page.drawText(dash.trim(), { x: margin, y: y + 2, size: base, font, color: ink });
    } else if (d.kind === "pair") {
      const f = d.bold ? bold : font;
      page.drawText(latin1(d.left), { x: margin, y: y + 2, size: d.size, font: f, color: ink });
      if (d.right) {
        const rw = f.widthOfTextAtSize(latin1(d.right), d.size);
        page.drawText(latin1(d.right), { x: W - margin - rw, y: y + 2, size: d.size, font: f, color: ink });
      }
    } else if (d.kind === "text") {
      const f = d.bold ? bold : font;
      const tw = f.widthOfTextAtSize(d.text, d.size);
      const x = d.align === "center" ? (W - tw) / 2 : d.align === "right" ? W - margin - tw : margin;
      page.drawText(d.text, { x, y: y + 2, size: d.size, font: f, color: ink });
    }
  }
  return doc.save();
}

function shopHeader(s: Settings, base: number): ReceiptLine[] {
  const lines: ReceiptLine[] = [
    { kind: "text", text: tradeUpper(s), size: base + 4, bold: true, align: "center" },
  ];
  const comp = clean(s.companyName);
  if (comp && comp.toUpperCase() !== tradeUpper(s))
    lines.push({ kind: "text", text: comp, align: "center" });
  if (companyLine(s)) lines.push({ kind: "text", text: companyLine(s), size: base - 1, align: "center" });
  if (addr(s)) lines.push({ kind: "text", text: addr(s), size: base - 1, align: "center" });
  lines.push({ kind: "sep" });
  return lines;
}

async function buildOsReceipt(id: string, widthMm: number) {
  const os = await prisma.workOrder.findUnique({
    where: { id },
    include: { customer: true, device: true, technician: true, items: true, payments: true },
  });
  if (!os) throw new Error("OS não encontrada");
  const s = await loadSettings();
  const base = widthMm >= 80 ? 9 : 8;
  const paid = os.payments.filter((p) => p.status === "PAGO").reduce((a, p) => a + p.amount, 0);
  const lines: ReceiptLine[] = [
    ...shopHeader(s, base),
    { kind: "text", text: "ORDEM DE SERVICO", size: base + 2, bold: true, align: "center" },
    { kind: "text", text: os.number, size: base + 5, bold: true, align: "center" },
    { kind: "text", text: `Aberta em ${dateTime(os.createdAt)}`, size: base - 1, align: "center" },
    { kind: "sep" },
    { kind: "pair", left: "Cliente:", right: "", bold: true },
    { kind: "text", text: os.customer.name, bold: true },
  ];
  if (os.customer.phone) lines.push({ kind: "text", text: `Tel: ${phone(os.customer.phone)}` });
  if (os.customer.document)
    lines.push({ kind: "text", text: `Doc: ${documentBr(os.customer.document)}` });
  lines.push(
    { kind: "sep" },
    { kind: "text", text: "EQUIPAMENTO", bold: true },
    {
      kind: "text",
      text: `${os.device.brand} ${os.device.model}${os.device.color ? " " + os.device.color : ""}`,
      bold: true,
    }
  );
  if (os.device.imei) lines.push({ kind: "text", text: `IMEI: ${os.device.imei}` });
  if (os.device.serialNumber) lines.push({ kind: "text", text: `S/N: ${os.device.serialNumber}` });
  if (os.accessoriesIn) lines.push({ kind: "text", text: `Acessorios: ${os.accessoriesIn}` });
  lines.push({ kind: "sep" }, { kind: "text", text: "DEFEITO RELATADO", bold: true }, { kind: "text", text: os.reportedIssue });
  if (os.diagnosis) lines.push({ kind: "text", text: "DIAGNOSTICO", bold: true }, { kind: "text", text: os.diagnosis });
  if (os.solution) lines.push({ kind: "text", text: "SERVICO", bold: true }, { kind: "text", text: os.solution });
  if (os.items.length) {
    lines.push({ kind: "sep" }, { kind: "text", text: "ITENS", bold: true });
    for (const item of os.items) {
      lines.push({
        kind: "pair",
        left: `${item.qty}x ${item.description}`,
        right: money(item.qty * item.unitPrice),
      });
    }
  }
  lines.push({ kind: "sep" });
  if (os.laborTotal) lines.push({ kind: "pair", left: "Servicos", right: money(os.laborTotal) });
  if (os.partsTotal) lines.push({ kind: "pair", left: "Pecas", right: money(os.partsTotal) });
  if (os.discount) lines.push({ kind: "pair", left: "Desconto", right: `- ${money(os.discount)}` });
  lines.push({ kind: "pair", left: "TOTAL", right: money(os.total), size: base + 3, bold: true });
  lines.push({ kind: "pair", left: "Pago", right: money(paid) });
  lines.push({ kind: "pair", left: "Saldo", right: money(os.total - paid), bold: true });
  lines.push({ kind: "sep" });
  const st = OS_STATUS[os.status as OsStatus]?.label || os.status;
  lines.push({ kind: "text", text: `Status: ${st}` });
  if (os.technician?.name) lines.push({ kind: "text", text: `Tecnico: ${os.technician.name}` });
  if (os.estimatedReadyAt)
    lines.push({ kind: "text", text: `Previsao: ${dateTime(os.estimatedReadyAt)}`, bold: true });
  lines.push({ kind: "text", text: `Garantia: ${os.warrantyDays} dias` });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  if (s.osTerms) lines.push({ kind: "sep" }, { kind: "text", text: s.osTerms, size: base - 2 });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: "Assinatura do cliente", size: base - 1, align: "center" },
    { kind: "space", h: 14 },
    { kind: "text", text: "Guarde este comprovante.", size: base - 1, align: "center" }
  );
  return renderReceipt(widthMm, lines);
}

async function buildQuoteReceipt(id: string, widthMm: number) {
  const q = await prisma.quote.findUnique({
    where: { id },
    include: { customer: true, device: true, items: true },
  });
  if (!q) throw new Error("Orcamento nao encontrado");
  const s = await loadSettings();
  const base = widthMm >= 80 ? 9 : 8;
  const lines: ReceiptLine[] = [
    ...shopHeader(s, base),
    { kind: "text", text: "ORCAMENTO", size: base + 2, bold: true, align: "center" },
    { kind: "text", text: q.number, size: base + 5, bold: true, align: "center" },
    { kind: "text", text: `Valido ate ${dateOnly(q.validUntil)}`, size: base - 1, align: "center" },
    { kind: "sep" },
    { kind: "text", text: q.customer.name, bold: true },
  ];
  if (q.customer.phone) lines.push({ kind: "text", text: `Tel: ${phone(q.customer.phone)}` });
  if (q.device) lines.push({ kind: "text", text: `Equipamento: ${q.device.brand} ${q.device.model}` });
  lines.push({ kind: "sep" }, { kind: "text", text: "ITENS", bold: true });
  for (const item of q.items) {
    lines.push({
      kind: "pair",
      left: `${item.qty}x ${item.description}`,
      right: money(item.qty * item.unitPrice),
    });
  }
  lines.push({ kind: "sep" });
  if (q.discount) lines.push({ kind: "pair", left: "Desconto", right: `- ${money(q.discount)}` });
  lines.push({ kind: "pair", left: "TOTAL", right: money(q.total), size: base + 3, bold: true });
  if (q.notes) lines.push({ kind: "sep" }, { kind: "text", text: q.notes, size: base - 1 });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: "De acordo do cliente", size: base - 1, align: "center" }
  );
  return renderReceipt(widthMm, lines);
}

async function buildInvoiceReceipt(id: string, widthMm: number) {
  const inv = await prisma.invoice.findUnique({
    where: { id },
    include: { customer: true, items: true, workOrder: true, payments: true },
  });
  if (!inv) throw new Error("Nota nao encontrada");
  const s = await loadSettings();
  const base = widthMm >= 80 ? 9 : 8;
  const title =
    inv.type === "RECIBO" ? "RECIBO" : inv.type === "VENDA" ? "NOTA DE VENDA" : "NOTA DE SERVICO";
  const paid = inv.payments.filter((p) => p.status === "PAGO").reduce((a, p) => a + p.amount, 0);
  const lines: ReceiptLine[] = [
    ...shopHeader(s, base),
    { kind: "text", text: title, size: base + 2, bold: true, align: "center" },
    { kind: "text", text: inv.number, size: base + 5, bold: true, align: "center" },
    {
      kind: "text",
      text: dateOnly(inv.issuedAt || inv.createdAt),
      size: base - 1,
      align: "center",
    },
    { kind: "sep" },
    { kind: "text", text: inv.customer.name, bold: true },
  ];
  if (inv.customer.document)
    lines.push({ kind: "text", text: `Doc: ${documentBr(inv.customer.document)}` });
  if (inv.workOrder) lines.push({ kind: "text", text: `Referente a ${inv.workOrder.number}` });
  lines.push({ kind: "sep" }, { kind: "text", text: "ITENS", bold: true });
  for (const item of inv.items) {
    lines.push({
      kind: "pair",
      left: `${item.qty}x ${item.description}`,
      right: money(item.qty * item.unitPrice),
    });
  }
  lines.push({ kind: "sep" });
  lines.push({ kind: "pair", left: "Subtotal", right: money(inv.subtotal) });
  if (inv.discount) lines.push({ kind: "pair", left: "Desconto", right: `- ${money(inv.discount)}` });
  if (inv.tax) lines.push({ kind: "pair", left: "Impostos", right: money(inv.tax) });
  lines.push({ kind: "pair", left: "TOTAL", right: money(inv.total), size: base + 3, bold: true });
  lines.push({ kind: "pair", left: "Pago", right: money(paid) });
  lines.push({ kind: "text", text: `Status: ${inv.status}` });
  if (inv.notes) lines.push({ kind: "sep" }, { kind: "text", text: inv.notes, size: base - 1 });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: "Assinatura / carimbo", size: base - 1, align: "center" }
  );
  return renderReceipt(widthMm, lines);
}
