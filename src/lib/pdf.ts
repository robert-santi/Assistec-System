import { PDFDocument, rgb, StandardFonts, type PDFImage, type PDFPage } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { money, documentBr, phone, dateTime, dateOnly } from "@/lib/format";
import { branchProfile, branchStatusLabel } from "@/lib/branch";
import { barcodeModules } from "@/lib/barcode";

const ink = rgb(0.05, 0.07, 0.13);
const muted = rgb(0.42, 0.39, 0.34);
const brass = rgb(0.169, 0.561, 1);
const line = rgb(0.82, 0.78, 0.7);
const paper = rgb(0.97, 0.95, 0.91);

type Settings = Awaited<ReturnType<typeof loadSettings>>;

/** Logo da LOJA (data URL guardada nas Configurações); null sem logo. */
async function loadShopLogo(doc: PDFDocument, s: Settings): Promise<PDFImage | null> {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(s.shopLogo || "");
  if (!m) return null;
  try {
    const bytes = Buffer.from(m[2], "base64");
    return m[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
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
      shopLogo: "",
      osTerms: "",
      branch: "ASSISTENCIA",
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

/** Nome real da loja: o padrão "Assistec System" conta como não configurado. */
function realName(v: string | null | undefined) {
  const c = clean(v);
  return c.toLowerCase() === "assistec system" ? "" : c;
}

/** Nome fantasia em destaque; sem ele, razão social; sem nada, genérico. */
function shopDisplayName(s: Settings) {
  return realName(s.tradeName) || realName(s.companyName) || "Minha oficina";
}

function tradeUpper(s: Settings) {
  return latin1(shopDisplayName(s)).toUpperCase();
}

/** Linhas de dados da loja sob o nome fantasia (só o que estiver cadastrado). */
function shopSubLines(s: Settings) {
  const company = realName(s.companyName);
  return [
    company && company !== realName(s.tradeName) ? company : "",
    companyLine(s),
    addr(s),
  ].filter(Boolean);
}

/** Crédito discreto no rodapé dos impressos. */
function drawCredit(page: PDFPage, width: number, font: Awaited<ReturnType<PDFDocument["embedFont"]>>) {
  const text = "Gerado pelo Assistec System";
  const size = 7;
  page.drawText(text, {
    x: (width - font.widthOfTextAtSize(text, size)) / 2,
    y: 24,
    size,
    font,
    color: muted,
  });
}

/**
 * Cabeçalho A4 dos documentos: logo da loja (se houver) + nome fantasia em
 * destaque + dados cadastrados à esquerda; título/número/data à direita.
 * Retorna o y onde o corpo começa.
 */
async function drawA4Header(
  doc: PDFDocument,
  page: PDFPage,
  s: Settings,
  title: string,
  number: string,
  sub: string
) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const subLines = shopSubLines(s);
  const headerH = Math.max(92, 66 + subLines.length * 12);
  page.drawRectangle({ x: 0, y: height - headerH, width, height: headerH, color: rgb(0.05, 0.07, 0.13) });
  page.drawRectangle({ x: 0, y: height - headerH - 4, width, height: 4, color: brass });
  let textX = 36;
  const logo = await loadShopLogo(doc, s);
  if (logo) {
    const box = 56;
    const scale = Math.min(box / logo.width, box / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    page.drawImage(logo, { x: 36, y: height - 18 - box + (box - h) / 2, width: w, height: h });
    textX = 36 + box + 12;
  }
  page.drawText(tradeUpper(s).slice(0, 42), {
    x: textX, y: height - 40, size: 16, font: bold, color: rgb(0.169, 0.561, 1),
  });
  subLines.forEach((lineText, i) => {
    page.drawText(latin1(lineText).slice(0, 78), {
      x: textX, y: height - 56 - i * 12, size: 8, font, color: rgb(0.75, 0.73, 0.68),
    });
  });
  page.drawText(title, { x: width - 210, y: height - 40, size: 11, font: bold, color: rgb(1, 1, 1) });
  page.drawText(number, { x: width - 210, y: height - 58, size: 14, font: bold, color: rgb(0.169, 0.561, 1) });
  page.drawText(sub, { x: width - 210, y: height - 72, size: 8, font, color: rgb(0.75, 0.73, 0.68) });
  return height - headerH - 26;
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
  const profile = branchProfile(s.branch);
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  let y = await drawA4Header(doc, page, s, profile.osLabel.toUpperCase(), os.number, dateTime(os.createdAt));
  const write = (text: string, x: number, size = 9, b = false, c = ink) => {
    page.drawText(latin1(text).slice(0, 110), { x, y, size, font: b ? bold : font, color: c });
  };

  write(profile.customerSingular.toUpperCase(), 36, 8, true, brass);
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
  write(profile.deviceSingular.toUpperCase(), 36, 8, true, brass);
  y -= 14;
  write(`${os.device.brand} ${os.device.model}${profile.features.deviceCondition ? "  ·  " + os.device.type : ""}${os.device.color ? " · " + os.device.color : ""}`, 36, 10, true);
  if (profile.features.imei) {
    y -= 13;
    write(
      `IMEI ${os.device.imei || "—"}  ·  S/N ${os.device.serialNumber || "—"}  ·  ${os.device.storage || ""} ${os.device.ram || ""}`,
      36,
      8,
      false,
      muted
    );
  }
  y -= 12;
  write(`${profile.id === "ASSISTENCIA" ? "Acessorios recebidos" : "Itens recebidos"}: ${os.accessoriesIn || "nao informados"}`, 36, 8, false, muted);

  y -= 18;
  write(profile.defectLabel.toUpperCase(), 36, 8, true, brass);
  y -= 14;
  wrap(os.reportedIssue, 36, 9);

  if (os.diagnosis) {
    y -= 8;
    write(profile.id === "ASSISTENCIA" ? "DIAGNOSTICO" : "AVALIACAO", 36, 8, true, brass);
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
  // Peça interna é só baixa/custo: nunca aparece no impresso do cliente.
  for (const item of os.items.filter((i) => i.type !== "PECA_INTERNA")) {
    page.drawText(item.type === "PECA" ? (profile.id === "ASSISTENCIA" ? "Peca" : "Item") : "Serv.", { x: 42, y, size: 8, font, color: ink });
    page.drawText(item.description.slice(0, 48), { x: 90, y, size: 8, font, color: ink });
    page.drawText(String(item.qty), { x: 360, y, size: 8, font, color: ink });
    page.drawText(money(item.unitPrice), { x: 400, y, size: 8, font, color: ink });
    page.drawText(money(item.qty * item.unitPrice), { x: 490, y, size: 8, font, color: ink });
    y -= 14;
  }

  y -= 10;
  const st = branchStatusLabel(profile, os.status);
  write(`Status: ${st}   ·   ${profile.technicianLabel}: ${os.technician?.name || "a definir"}   ·   Garantia: ${os.warrantyDays} dias`, 36, 8, false, muted);
  y -= 22;
  page.drawText(`Servicos  ${money(os.laborTotal)}`, { x: 360, y, size: 9, font, color: ink });
  y -= 13;
  page.drawText(`${profile.id === "ASSISTENCIA" ? "Pecas" : "Itens"}  ${money(os.partsTotal)}`, { x: 360, y, size: 9, font, color: ink });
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
  wrap(s.osTerms || "", 36, 7, muted, true);

  y -= 28;
  page.drawLine({ start: { x: 50, y }, end: { x: 250, y }, thickness: 0.7, color: ink });
  page.drawLine({ start: { x: 345, y }, end: { x: 545, y }, thickness: 0.7, color: ink });
  y -= 12;
  page.drawText(`Assinatura do ${profile.customerSingular.toLowerCase()}`, { x: 80, y, size: 8, font, color: muted });
  page.drawText("Assinatura da oficina", { x: 385, y, size: 8, font, color: muted });

  if (clean(s.pixKey)) {
    y -= 22;
    page.drawText(`PIX: ${s.pixKey}   ·   Via da loja / ${profile.customerSingular.toLowerCase()}`, { x: 36, y, size: 8, font, color: muted });
  }

  function wrap(text: string, x: number, size: number, c = ink, b = false) {
    const max = 90;
    const words = text.split(/\s+/);
    let lineStr = "";
    for (const w of words) {
      const next = lineStr ? `${lineStr} ${w}` : w;
      if (next.length > max) {
        page.drawText(latin1(lineStr), { x, y, size, font: b ? bold : font, color: c });
        y -= size + 4;
        lineStr = w;
      } else lineStr = next;
    }
    if (lineStr) {
      page.drawText(latin1(lineStr).slice(0, 110), { x, y, size, font: b ? bold : font, color: c });
      y -= size + 4;
    }
  }

  void paper;
  drawCredit(page, width, font);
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

  const title =
    inv.type === "RECIBO" ? "RECIBO" : inv.type === "VENDA" ? "NOTA DE VENDA" : "NOTA DE SERVICO";
  let y = await drawA4Header(
    doc, page, s, title, inv.number,
    inv.issuedAt ? dateOnly(inv.issuedAt) : dateOnly(inv.createdAt)
  );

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
  page.drawText(latin1(inv.notes || "Documento auxiliar de controle interno.").slice(0, 110), {
    x: 36,
    y,
    size: 8,
    font: bold,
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
  drawCredit(page, width, font);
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

  let y = await drawA4Header(doc, page, s, "ORCAMENTO", q.number, `Valido ate ${dateOnly(q.validUntil)}`);
  page.drawText("CLIENTE", { x: 36, y, size: 8, font: bold, color: brass });
  y -= 14;
  page.drawText(q.customer.name, { x: 36, y, size: 11, font: bold, color: ink });
  y -= 13;
  page.drawText(`${documentBr(q.customer.document)}  ·  ${phone(q.customer.phone)}`, { x: 36, y, size: 8, font, color: muted });
  if (q.device) {
    y -= 12;
    page.drawText(`${branchProfile(s.branch).deviceSingular}: ${q.device.brand} ${q.device.model}`, { x: 36, y, size: 8, font, color: muted });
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
    page.drawText(latin1(q.notes).slice(0, 110), { x: 36, y, size: 8, font: bold, color: muted });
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
  page.drawText(latin1(shopDisplayName(s)), { x: 400, y, size: 8, font, color: muted });
  drawCredit(page, width, font);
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

  const logo = await loadShopLogo(doc, s);
  let page = doc.addPage([W, H]);
  let pageNo = 1;
  const header = () => {
    page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: rgb(0.05, 0.07, 0.13) });
    page.drawRectangle({ x: 0, y: H - 68, width: W, height: 4, color: brass });
    let logoX = margin;
    if (logo) {
      const box = 40;
      const scale = Math.min(box / logo.width, box / logo.height);
      page.drawImage(logo, { x: margin, y: H - 12 - box + (box - logo.height * scale) / 2, width: logo.width * scale, height: logo.height * scale });
      logoX = margin + box + 10;
    }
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
  | { kind: "image"; dataUrl: string }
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
    | { kind: "image"; img: PDFImage; w: number; h: number }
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
    if (line.kind === "image") {
      const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(line.dataUrl);
      if (m) {
        try {
          const bytes = Buffer.from(m[2], "base64");
          const img = m[1] === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          const maxW = Math.min(usable * 0.6, 36 * MM);
          const maxH = 24 * MM;
          const scale = Math.min(maxW / img.width, maxH / img.height);
          drawn.push({ kind: "image", img, w: img.width * scale, h: img.height * scale + 6 });
        } catch { /* logo inválida: cupom sai só com texto */ }
      }
    }
    else if (line.kind === "sep") drawn.push({ kind: "sep", h: base + 4 });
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
    if (d.kind === "image") {
      page.drawImage(d.img, { x: (W - d.w) / 2, y: y + 3, width: d.w, height: d.h - 6 });
    } else if (d.kind === "sep") {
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
  const lines: ReceiptLine[] = [];
  if (s.shopLogo) lines.push({ kind: "image", dataUrl: s.shopLogo });
  lines.push({ kind: "text", text: tradeUpper(s), size: base + 4, bold: true, align: "center" });
  for (const lineText of shopSubLines(s))
    lines.push({ kind: "text", text: lineText, size: base - 1, align: "center" });
  lines.push({ kind: "sep" });
  return lines;
}

/** Crédito discreto no fim do cupom, abaixo da assinatura. */
function creditLines(base: number): ReceiptLine[] {
  return [
    { kind: "space", h: 10 },
    { kind: "text", text: "Gerado pelo Assistec System", size: base - 2, align: "center" },
  ];
}

async function buildOsReceipt(id: string, widthMm: number) {
  const os = await prisma.workOrder.findUnique({
    where: { id },
    include: { customer: true, device: true, technician: true, items: true, payments: true },
  });
  if (!os) throw new Error("OS não encontrada");
  const s = await loadSettings();
  const profile = branchProfile(s.branch);
  const base = widthMm >= 80 ? 9 : 8;
  const paid = os.payments.filter((p) => p.status === "PAGO").reduce((a, p) => a + p.amount, 0);
  const lines: ReceiptLine[] = [
    ...shopHeader(s, base),
    { kind: "text", text: profile.osLabel.toUpperCase(), size: base + 2, bold: true, align: "center" },
    { kind: "text", text: os.number, size: base + 5, bold: true, align: "center" },
    { kind: "text", text: `Aberta em ${dateTime(os.createdAt)}`, size: base - 1, align: "center" },
    { kind: "sep" },
    { kind: "pair", left: `${profile.customerSingular}:`, right: "", bold: true },
    { kind: "text", text: os.customer.name, bold: true },
  ];
  if (os.customer.phone) lines.push({ kind: "text", text: `Tel: ${phone(os.customer.phone)}` });
  if (os.customer.document)
    lines.push({ kind: "text", text: `Doc: ${documentBr(os.customer.document)}` });
  lines.push(
    { kind: "sep" },
    { kind: "text", text: profile.deviceSingular.toUpperCase(), bold: true },
    {
      kind: "text",
      text: `${os.device.brand} ${os.device.model}${os.device.color ? " " + os.device.color : ""}`,
      bold: true,
    }
  );
  if (profile.features.imei && os.device.imei) lines.push({ kind: "text", text: `IMEI: ${os.device.imei}` });
  if (profile.features.imei && os.device.serialNumber) lines.push({ kind: "text", text: `S/N: ${os.device.serialNumber}` });
  if (os.accessoriesIn) lines.push({ kind: "text", text: `${profile.id === "ASSISTENCIA" ? "Acessorios" : "Itens"}: ${os.accessoriesIn}` });
  lines.push({ kind: "sep" }, { kind: "text", text: profile.defectLabel.toUpperCase(), bold: true }, { kind: "text", text: os.reportedIssue });
  if (os.diagnosis) lines.push({ kind: "text", text: profile.id === "ASSISTENCIA" ? "DIAGNOSTICO" : "AVALIACAO", bold: true }, { kind: "text", text: os.diagnosis });
  if (os.solution) lines.push({ kind: "text", text: "SERVICO", bold: true }, { kind: "text", text: os.solution });
  const billableItems = os.items.filter((i) => i.type !== "PECA_INTERNA");
  if (billableItems.length) {
    lines.push({ kind: "sep" }, { kind: "text", text: "ITENS", bold: true });
    for (const item of billableItems) {
      lines.push({
        kind: "pair",
        left: `${item.qty}x ${item.description}`,
        right: money(item.qty * item.unitPrice),
      });
    }
  }
  lines.push({ kind: "sep" });
  if (os.laborTotal) lines.push({ kind: "pair", left: "Servicos", right: money(os.laborTotal) });
  if (os.partsTotal) lines.push({ kind: "pair", left: profile.id === "ASSISTENCIA" ? "Pecas" : "Itens", right: money(os.partsTotal) });
  if (os.discount) lines.push({ kind: "pair", left: "Desconto", right: `- ${money(os.discount)}` });
  lines.push({ kind: "pair", left: "TOTAL", right: money(os.total), size: base + 3, bold: true });
  lines.push({ kind: "pair", left: "Pago", right: money(paid) });
  lines.push({ kind: "pair", left: "Saldo", right: money(os.total - paid), bold: true });
  lines.push({ kind: "sep" });
  lines.push({ kind: "text", text: `Status: ${branchStatusLabel(profile, os.status)}` });
  if (os.technician?.name) lines.push({ kind: "text", text: `${profile.technicianLabel}: ${os.technician.name}` });
  if (os.estimatedReadyAt)
    lines.push({ kind: "text", text: `Previsao: ${dateTime(os.estimatedReadyAt)}`, bold: true });
  lines.push({ kind: "text", text: `Garantia: ${os.warrantyDays} dias` });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  if (s.osTerms) lines.push({ kind: "sep" }, { kind: "text", text: s.osTerms, size: base - 2, bold: true });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: `Assinatura do ${profile.customerSingular.toLowerCase()}`, size: base - 1, align: "center" },
    { kind: "space", h: 14 },
    { kind: "text", text: "Guarde este comprovante.", size: base - 1, align: "center" },
    ...creditLines(base)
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
  if (q.device) lines.push({ kind: "text", text: `${branchProfile(s.branch).deviceSingular}: ${q.device.brand} ${q.device.model}` });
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
  if (q.notes) lines.push({ kind: "sep" }, { kind: "text", text: q.notes, size: base - 1, bold: true });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: `De acordo do ${branchProfile(s.branch).customerSingular.toLowerCase()}`, size: base - 1, align: "center" },
    ...creditLines(base)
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
  if (inv.notes) lines.push({ kind: "sep" }, { kind: "text", text: inv.notes, size: base - 1, bold: true });
  if (clean(s.pixKey)) lines.push({ kind: "text", text: `PIX: ${s.pixKey}`, bold: true });
  lines.push(
    { kind: "space", h: 26 },
    { kind: "text", text: "___________________________", align: "center" },
    { kind: "text", text: "Assinatura / carimbo", size: base - 1, align: "center" },
    ...creditLines(base)
  );
  return renderReceipt(widthMm, lines);
}

// ---------------------------------------------------------------------------
// Etiquetas de produto como documento próprio (correção 27/12/2026, teste
// real na POS-58 do Robert): antes imprimia a tela do app via
// window.print(), carregando a casca (padding/altura/overflow) e refém do
// papel do diálogo — rolo girando sem sair etiqueta e PDF minúsculo em A4.
// Agora é PDF gerado no servidor, igual ao cupom: no rolo, uma página por
// linha no tamanho exato do modelo (margens + colunas + espaços); na folha
// A4 adesiva, grade paginada. Sem casca, sem escala do diálogo.
// ---------------------------------------------------------------------------


export type LabelPdfModel = {
  mode: "rolo" | "folha";
  widthMm: number;
  heightMm: number;
  columns: number;
  gapXMm: number;
  gapYMm: number;
  marginTopMm: number;
  marginLeftMm: number;
  nameFontPt: number;
  priceFontPt: number;
};

const clampNum = (v: number, min: number, max: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** Modelo vindo da tela, sempre limitado às faixas da personalização. */
export function sanitizeLabelModel(m: Partial<LabelPdfModel>): LabelPdfModel {
  return {
    mode: m.mode === "folha" ? "folha" : "rolo",
    widthMm: clampNum(Number(m.widthMm), 15, 210, 40),
    heightMm: clampNum(Number(m.heightMm), 10, 300, 30),
    columns: Math.round(clampNum(Number(m.columns), 1, 8, 1)),
    gapXMm: clampNum(Number(m.gapXMm), 0, 30, 2),
    gapYMm: clampNum(Number(m.gapYMm), 0, 30, 0),
    marginTopMm: clampNum(Number(m.marginTopMm), 0, 50, 0),
    marginLeftMm: clampNum(Number(m.marginLeftMm), 0, 50, 0),
    nameFontPt: clampNum(Number(m.nameFontPt) || 0, 0, 40, 0),
    priceFontPt: clampNum(Number(m.priceFontPt) || 0, 0, 60, 0),
  };
}

/** Tamanho exato da página do rolo (uma linha por página), em mm. */
export function labelRollPageMm(m: LabelPdfModel) {
  return {
    widthMm: m.marginLeftMm * 2 + m.columns * m.widthMm + (m.columns - 1) * m.gapXMm,
    heightMm: m.marginTopMm * 2 + m.heightMm + m.gapYMm,
  };
}

type LabelItem = { name: string; sku: string; barcode: string | null; imei?: string | null; price: number };

export async function buildLabelsPdf(
  ids: string[],
  copies: number,
  rawModel: Partial<LabelPdfModel>
) {
  const m = sanitizeLabelModel(rawModel);
  const nCopies = Math.round(clampNum(Number(copies), 1, 50, 1));
  const wanted = [...new Set(ids.filter(Boolean))].slice(0, 200);
  const found = wanted.length
    ? await prisma.product.findMany({ where: { id: { in: wanted } } })
    : await prisma.product.findMany({ where: { active: true }, take: 24, orderBy: { name: "asc" } });
  const byId = new Map(found.map((p) => [p.id, p]));
  const ordered = wanted.length
    ? wanted.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p)
    : found;
  if (!ordered.length) throw new Error("Nenhum produto para etiquetar");
  const items: LabelItem[] = ordered.flatMap((p) =>
    Array.from({ length: nCopies }, () => ({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      imei: p.category === "APARELHO" ? p.imei1 : null,
      price: p.salePrice,
    }))
  );
  const s = await loadSettings();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const shop = tradeUpper(s);

  const namePt = m.nameFontPt > 0 ? m.nameFontPt : Math.max(7, Math.min(14, m.heightMm * 0.28));
  const pricePt = m.priceFontPt > 0 ? m.priceFontPt : Math.max(9, Math.min(20, m.heightMm * 0.4));
  const codePt = Math.max(6.5, Math.min(14, m.heightMm * 0.3));

  const fit = (text: string, size: number, b: boolean, maxW: number) => {
    const f = b ? bold : font;
    let t = latin1(text);
    while (t.length > 1 && f.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -1);
    return t;
  };
  const wrapFit = (text: string, size: number, maxW: number, maxLines: number) => {
    const words = latin1(text).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (bold.widthOfTextAtSize(next, size) > maxW && cur) {
        lines.push(cur);
        cur = w;
        if (lines.length === maxLines) break;
      } else cur = next;
    }
    if (lines.length < maxLines && cur) lines.push(cur);
    return lines.slice(0, maxLines).map((l) => fit(l, size, true, maxW));
  };

  // Desenha uma etiqueta dentro do retângulo (x, yBase) de w×h pontos.
  const drawLabel = (page: PDFPage, item: LabelItem, x: number, yBase: number) => {
    const w = m.widthMm * MM;
    const h = m.heightMm * MM;
    const pad = Math.min(1.5 * MM, w * 0.05);
    const innerW = w - pad * 2;
    page.drawRectangle({
      x, y: yBase, width: w, height: h,
      borderColor: rgb(0.25, 0.25, 0.25), borderWidth: 0.5,
    });
    const center = (text: string, y: number, size: number, b: boolean) => {
      const f = b ? bold : font;
      const t = fit(text, size, b, innerW);
      page.drawText(t, { x: x + (w - f.widthOfTextAtSize(t, size)) / 2, y, size, font: f, color: ink });
    };
    // Layout com orçamento de altura: fontes escalam com a etiqueta e o
    // código de barras fica com o espaço que sobra — nada sobrepõe nem
    // sai da borda, mesmo em etiqueta baixa (22 mm) ou nome comprido.
    const scale = Math.min(1, Math.max(0.55, m.heightMm / 30));
    const shopPt = Math.max(5.5, namePt * 0.65 * scale);
    const nameS = namePt * scale;
    const priceS = pricePt * scale;
    const codeS = codePt * 0.8 * scale;
    const skuPt = Math.max(5.5, namePt * 0.7 * scale);
    const gap = 0.8 * MM * scale;
    const bottomH = pad + priceS * 1.15 + skuPt * 1.2 + codeS * 1.25 + gap * 2;
    let nameLines = wrapFit(item.name, nameS, innerW, h >= 28 * MM ? 2 : 1);
    const topH = () => pad + shopPt * 1.2 + nameLines.length * nameS * 1.15 + gap;
    if (h - topH() - bottomH < 3.5 * MM && nameLines.length > 1) {
      nameLines = wrapFit(item.name, nameS, innerW, 1);
    }
    let y = yBase + h - pad - shopPt;
    center(shop, y, shopPt, true);
    for (const lineText of nameLines) {
      y -= nameS * 1.15;
      center(lineText, y, nameS, true);
    }
    // Código de barras: módulos oficiais com zona de silêncio, 88% da largura.
    const code = (item.imei || item.barcode || item.sku || "0").trim();
    const { modules } = barcodeModules(code);
    const quiet = 8;
    const barAreaW = innerW * 0.88;
    const moduleW = barAreaW / (modules.length + quiet * 2);
    const barTop = y - gap;
    const barH = Math.max(3 * MM, Math.min(m.heightMm * 0.34 * MM, barTop - (yBase + bottomH)));
    const barY = barTop - barH;
    const barX = x + (w - barAreaW) / 2 + quiet * moduleW;
    let run = 0;
    for (let i = 0; i <= modules.length; i++) {
      if (modules[i] === "1") run++;
      else if (run > 0) {
        page.drawRectangle({
          x: barX + (i - run) * moduleW, y: barY,
          width: run * moduleW, height: barH, color: rgb(0, 0, 0),
        });
        run = 0;
      }
    }
    center(code, barY - codeS * 1.15, codeS, false);
    center(item.imei ? `IMEI - SKU ${item.sku}` : `SKU ${item.sku}`, yBase + pad + priceS * 1.2, skuPt, false);
    center(money(item.price), yBase + pad * 0.7, priceS, true);
  };

  const rows: LabelItem[][] = [];
  for (let i = 0; i < items.length; i += m.columns) rows.push(items.slice(i, i + m.columns));

  if (m.mode === "rolo") {
    const pageMm = labelRollPageMm(m);
    for (const row of rows) {
      const page = doc.addPage([pageMm.widthMm * MM, pageMm.heightMm * MM]);
      row.forEach((item, col) => {
        const x = (m.marginLeftMm + col * (m.widthMm + m.gapXMm)) * MM;
        const yBase = (m.marginTopMm + m.gapYMm) * MM;
        drawLabel(page, item, x, yBase);
      });
    }
  } else {
    const pageW = 210 * MM;
    const pageH = 297 * MM;
    const rowsPerPage = Math.max(
      1,
      Math.floor((297 - m.marginTopMm * 2 + m.gapYMm) / (m.heightMm + m.gapYMm))
    );
    for (let start = 0; start < rows.length; start += rowsPerPage) {
      const page = doc.addPage([pageW, pageH]);
      rows.slice(start, start + rowsPerPage).forEach((row, r) => {
        row.forEach((item, col) => {
          const x = (m.marginLeftMm + col * (m.widthMm + m.gapXMm)) * MM;
          const topMm = m.marginTopMm + r * (m.heightMm + m.gapYMm);
          const yBase = pageH - (topMm + m.heightMm) * MM;
          drawLabel(page, item, x, yBase);
        });
      });
    }
  }
  return doc.save();
}

/** Relatório de um caixa (A4 ou térmica 80/58): vendas, formas, conferência. */
export async function buildCashReportPdf(id: string, format: PrintFormat = "80") {
  const { cashSummary, CASH_METHODS, parseCountedByMethod } = await import("@/lib/cash-summary");
  const { paymentMethodLabel } = await import("@/lib/constants");
  const reg = await prisma.cashRegister.findUnique({
    where: { id },
    include: {
      openedBy: { select: { name: true } },
      closedBy: { select: { name: true } },
      sales: { include: { payments: true, user: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      movements: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!reg) throw new Error("Caixa não encontrado");
  const s = await loadSettings();
  const summary = cashSummary(reg.openingAmount, reg.sales, reg.movements);
  const counted = parseCountedByMethod(reg.countedByMethod);
  const lines: { text: string; bold?: boolean; size?: number }[] = [
    { text: `Abertura: ${dateTime(reg.openedAt)} por ${reg.openedBy.name}` },
    ...(reg.closedAt ? [{ text: `Fechamento: ${dateTime(reg.closedAt)}${reg.closedBy ? ` por ${reg.closedBy.name}` : ""}` }] : [{ text: "Caixa ainda aberto" }]),
    { text: `Fundo de troco: ${money(reg.openingAmount)}` },
    { text: "", size: 4 },
    { text: "VENDAS", bold: true },
    ...reg.sales.map((sale) => ({
      text: `${sale.number} ${dateTime(sale.createdAt)} ${sale.user?.name || ""} ${sale.payments.length > 1 ? sale.payments.map((p) => paymentMethodLabel(p.method)).join("+") : paymentMethodLabel(sale.paymentMethod)} ${money(sale.total)}${sale.status === "EM_ABERTO" ? " (em aberto)" : ""}`,
    })),
    ...(reg.sales.length ? [] : [{ text: "Nenhuma venda." }]),
    { text: "", size: 4 },
    { text: "POR FORMA (esperado / contado)", bold: true },
    ...CASH_METHODS.map((m) => ({
      text: `${paymentMethodLabel(m)}: vendas ${money(summary.byMethod[m])} · esperado ${money(summary.expected[m])}${counted[m] ? ` · contado ${money(counted[m]!.counted)} · dif. ${money(counted[m]!.counted - counted[m]!.expected)}` : ""}`,
    })),
    { text: `Sangria: ${money(summary.sangria)} · Suprimento: ${money(summary.suprimento)}` },
    { text: `TOTAL DE VENDAS: ${money(summary.salesTotal)} (${summary.salesCount})`, bold: true, size: 11 },
    ...(reg.notes ? [{ text: `Obs.: ${reg.notes}` }] : []),
  ];

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  if (format === "a4") {
    let page = doc.addPage([595.28, 841.89]);
    let y = await drawA4Header(doc, page, s, "RELATORIO DE CAIXA", dateTime(reg.openedAt), reg.status);
    for (const line of lines) {
      if (y < 60) { page = doc.addPage([595.28, 841.89]); y = 800; }
      page.drawText(latin1(line.text).slice(0, 105), { x: 36, y, size: line.size ?? 9, font: line.bold ? bold : font, color: ink });
      y -= (line.size ?? 9) + 5;
    }
    drawCredit(page, 595.28, font);
  } else {
    const widthMm = Number(format);
    const width = (widthMm / 25.4) * 72;
    const margin = widthMm === 58 ? 14 : 18;
    const lineH = 12;
    const height = 90 + lines.length * lineH + 40;
    const page = doc.addPage([width, height]);
    let y = height - 28;
    page.drawText(tradeUpper(s).slice(0, 30), { x: margin, y, size: 11, font: bold, color: ink });
    y -= 15;
    page.drawText("RELATORIO DE CAIXA", { x: margin, y, size: 9, font: bold, color: brass });
    y -= 10;
    for (const line of lines) {
      y -= lineH;
      const max = widthMm === 58 ? 38 : 52;
      page.drawText(latin1(line.text).slice(0, max), { x: margin, y, size: Math.min(line.size ?? 8, 9), font: line.bold ? bold : font, color: ink });
    }
    drawCredit(page, width, font);
  }
  return doc.save();
}
