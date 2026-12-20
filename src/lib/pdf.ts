import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { money, documentBr, phone, dateTime, dateOnly } from "@/lib/format";
import { OS_STATUS, type OsStatus } from "@/lib/constants";

const ink = rgb(0.05, 0.07, 0.13);
const muted = rgb(0.42, 0.39, 0.34);
const brass = rgb(0.169, 0.561, 1);
const line = rgb(0.82, 0.78, 0.7);
const paper = rgb(0.97, 0.95, 0.91);

type Settings = Awaited<ReturnType<typeof loadSettings>>;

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

export async function buildOsPdf(id: string) {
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
  page.drawText(tradeUpper(s), {
    x: 36,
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

export async function buildInvoicePdf(id: string) {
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
  page.drawText(tradeUpper(s), { x: 36, y: height - 42, size: 16, font: bold, color: rgb(0.169, 0.561, 1) });
  const invLines = [
    clean(s.companyName) && clean(s.companyName) !== clean(s.tradeName) ? clean(s.companyName) : "",
    clean(s.document) ? `CNPJ ${s.document}` : "",
    addr(s),
  ].filter(Boolean);
  invLines.forEach((lineText, i) => {
    page.drawText(lineText.slice(0, 80), {
      x: 36,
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

export async function buildQuotePdf(id: string) {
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
  page.drawText(tradeUpper(s), { x: 36, y: height - 52, size: 16, font: bold, color: rgb(0.169, 0.561, 1) });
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

  let page = doc.addPage([W, H]);
  let pageNo = 1;
  const header = () => {
    page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: rgb(0.05, 0.07, 0.13) });
    page.drawRectangle({ x: 0, y: H - 68, width: W, height: 4, color: brass });
    page.drawText(latin1(tradeUpper(s)), { x: margin, y: H - 40, size: 15, font: bold, color: brass });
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
