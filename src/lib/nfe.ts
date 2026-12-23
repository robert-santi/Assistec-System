// Leitura do XML da NF-e (modelo 55) para importação de estoque.
// Parser próprio, tolerante a prefixo de namespace e a entidades XML.

export type NfeItem = {
  /** cProd: código do produto no fornecedor. */
  supplierCode: string;
  /** cEAN válido ("" quando SEM GTIN ou inválido). */
  barcode: string;
  name: string;
  ncm: string;
  cest: string;
  gtinTax: string;
  taxUnit: string;
  origin: number;
  unit: string;
  qty: number;
  costPrice: number;
  total: number;
};

export type NfeData = {
  /** Chave de acesso (44 dígitos), "" se não encontrada. */
  key: string;
  number: string;
  series: string;
  issuedAt: string;
  supplierName: string;
  supplierDoc: string;
  totalValue: number;
  items: NfeItem[];
};

export type NfeParseResult =
  | { ok: true; data: NfeData }
  | { ok: false; error: string };

function decodeEntities(s: string) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Conteúdo da primeira tag `name` dentro de `xml` (aceita prefixo de namespace). */
function tag(xml: string, name: string) {
  const m = xml.match(
    new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "i")
  );
  return m ? decodeEntities(m[1]).trim() : "";
}

/** Bloco interno da primeira tag `name` (para isolar emit/ide/total). */
function block(xml: string, name: string) {
  const m = xml.match(
    new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>`, "i")
  );
  return m ? m[1] : "";
}

function num(value: string) {
  const n = Number((value || "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

export function validEan(value: string) {
  const digits = (value || "").replace(/\D/g, "");
  if (![8, 12, 13, 14].includes(digits.length)) return "";
  if (/^0+$/.test(digits)) return "";
  return digits;
}

export function looksLikeXml(text: string) {
  return /<infNFe|<NFe|<nfeProc/i.test(text);
}

export function parseNfe(xmlRaw: string): NfeParseResult {
  const xml = (xmlRaw || "").replace(/^\uFEFF/, "");
  if (!xml.trim()) {
    return { ok: false, error: "O arquivo está vazio. Envie o XML da NF-e do fornecedor." };
  }
  // XML de evento (cancelamento, carta de correção etc.) não traz produtos.
  if (/<(?:[\w.-]+:)?procEventoNFe|<tpEvento>\s*1101/i.test(xml) && !/<(?:[\w.-]+:)?infNFe/i.test(xml)) {
    return {
      ok: false,
      error:
        "Esse arquivo é um XML de evento da NF-e (cancelamento ou carta de correção), não a nota com os produtos. Envie o XML da NF-e de compra.",
    };
  }
  if (!/<(?:[\w.-]+:)?infNFe/i.test(xml)) {
    return {
      ok: false,
      error:
        "Não encontramos uma NF-e nesse arquivo. Envie o XML da nota fiscal do fornecedor (arquivo .xml que acompanha o DANFE).",
    };
  }

  const ide = block(xml, "ide");
  const model = tag(ide, "mod");
  if (model && model !== "55") {
    return {
      ok: false,
      error: `Essa nota é do modelo ${model} (NFC-e/cupom), não uma NF-e de compra (modelo 55). Envie o XML da NF-e do fornecedor.`,
    };
  }

  const idMatch = xml.match(/<(?:[\w.-]+:)?infNFe[^>]*\bId\s*=\s*"NFe(\d{44})"/i);
  const key = idMatch?.[1] || tag(xml, "chNFe").replace(/\D/g, "").slice(0, 44);

  const emit = block(xml, "emit");
  const supplierName = tag(emit, "xNome");
  const supplierDoc = (tag(emit, "CNPJ") || tag(emit, "CPF")).replace(/\D/g, "");

  const dets = xml.match(/<(?:[\w.-]+:)?det(?:\s[^>]*)?>[\s\S]*?<\/(?:[\w.-]+:)?det>/gi) || [];
  const items: NfeItem[] = dets
    .map((d) => {
      const prod = block(d, "prod") || d;
      const qty = num(tag(prod, "qCom"));
      const costPrice = num(tag(prod, "vUnCom"));
      return {
        supplierCode: tag(prod, "cProd"),
        barcode: validEan(tag(prod, "cEAN")) || validEan(tag(prod, "cEANTrib")),
        name: tag(prod, "xProd"),
        ncm: tag(prod, "NCM"),
        cest: tag(prod, "CEST"),
        gtinTax: validEan(tag(prod, "cEANTrib")),
        taxUnit: tag(prod, "uTrib"),
        origin: Math.min(8, Math.max(0, Math.trunc(num(tag(d, "orig"))))),
        unit: tag(prod, "uCom") || "UN",
        qty,
        costPrice,
        total: num(tag(prod, "vProd")) || qty * costPrice,
      };
    })
    .filter((p) => p.name);

  if (items.length === 0) {
    return {
      ok: false,
      error:
        "A nota foi reconhecida, mas nenhum produto foi encontrado nela. Confira se o XML é o da NF-e completa (com os itens) e tente de novo.",
    };
  }

  const totalBlock = block(xml, "ICMSTot");
  return {
    ok: true,
    data: {
      key,
      number: tag(ide, "nNF"),
      series: tag(ide, "serie"),
      issuedAt: tag(ide, "dhEmi") || tag(ide, "dEmi"),
      supplierName,
      supplierDoc,
      totalValue: num(tag(totalBlock, "vNF")) || items.reduce((s, i) => s + i.total, 0),
      items,
    },
  };
}
