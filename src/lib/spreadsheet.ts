// Leitura de planilha de estoque (CSV ou linhas já extraídas do .xlsx)
// para migração de outro sistema. Cabeçalhos em pt-BR, valores com
// vírgula decimal e separador de milhar são aceitos.

export type SheetRow = {
  /** Linha na planilha (1 = cabeçalho), para apontar erros. */
  line: number;
  sku: string;
  name: string;
  barcode: string;
  category: string;
  qty: number | null;
  costPrice: number | null;
  salePrice: number | null;
  errors: string[];
};

export function normalizeText(value: string) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "1.234,56" | "1234.56" | "R$ 49,90" -> número; null se não der para ler. */
export function parseBrNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim().replace(/R\$\s*/gi, "").replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) {
    // Vírgula decimal: pontos são separador de milhar.
    s = s.replace(/\./g, "").replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const HEADER_ALIASES: Record<string, string[]> = {
  sku: ["sku", "codigo", "cod", "codigo interno", "referencia", "ref"],
  name: ["nome", "produto", "descricao", "item", "nome do produto", "descricao do produto"],
  barcode: ["codigo de barras", "ean", "gtin", "barcode", "cod barras", "codigo barras"],
  category: ["categoria", "tipo", "grupo"],
  qty: ["estoque", "quantidade", "qtd", "qtde", "saldo", "estoque atual", "quantidade em estoque"],
  costPrice: ["custo", "preco de custo", "valor de custo", "preco custo", "custo unitario"],
  salePrice: ["preco de venda", "venda", "preco", "valor de venda", "preco venda", "valor"],
};

function mapHeaders(headers: string[]) {
  const map = new Map<number, string>();
  headers.forEach((h, i) => {
    const norm = normalizeText(h);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(norm) && ![...map.values()].includes(field)) {
        map.set(i, field);
        break;
      }
    }
  });
  return map;
}

const CATEGORY_ALIASES: Record<string, string> = {
  peca: "PECA",
  pecas: "PECA",
  acessorio: "ACESSORIO",
  acessorios: "ACESSORIO",
  insumo: "INSUMO",
  insumos: "INSUMO",
};

/**
 * Converte linhas brutas (primeira = cabeçalho) em linhas de importação
 * com erros por linha. Retorna erro geral quando falta a coluna de nome.
 */
export function rowsToSheetRows(
  rawRows: unknown[][]
): { ok: true; rows: SheetRow[] } | { ok: false; error: string } {
  const nonEmpty = rawRows
    .map((cells, i) => ({ cells, line: i + 1 }))
    .filter(({ cells }) => cells.some((c) => String(c ?? "").trim() !== ""));
  if (nonEmpty.length < 2) {
    return {
      ok: false,
      error: "A planilha precisa ter a linha de cabeçalho e pelo menos um produto.",
    };
  }
  const headers = nonEmpty[0].cells.map((c) => String(c ?? ""));
  const map = mapHeaders(headers);
  if (![...map.values()].includes("name")) {
    return {
      ok: false,
      error:
        "Não encontramos a coluna do nome do produto. Use cabeçalhos como: Nome, Código de barras, Estoque, Custo, Preço de venda (baixe o modelo de planilha se preferir).",
    };
  }

  const rows: SheetRow[] = nonEmpty.slice(1).map(({ cells, line }) => {
    const get = (field: string) => {
      for (const [i, f] of map) if (f === field) return cells[i];
      return undefined;
    };
    const errors: string[] = [];
    const name = String(get("name") ?? "").trim();
    if (!name) errors.push("sem nome do produto");

    const qtyRaw = get("qty");
    const qty = qtyRaw === undefined || String(qtyRaw).trim() === "" ? 0 : parseBrNumber(qtyRaw);
    if (qty === null) errors.push("quantidade inválida");
    else if (qty < 0) errors.push("quantidade negativa");

    const costRaw = get("costPrice");
    const costPrice =
      costRaw === undefined || String(costRaw).trim() === "" ? null : parseBrNumber(costRaw);
    if (costRaw !== undefined && String(costRaw).trim() !== "" && costPrice === null)
      errors.push("custo inválido");
    if (costPrice !== null && costPrice < 0) errors.push("custo negativo");

    const saleRaw = get("salePrice");
    const salePrice =
      saleRaw === undefined || String(saleRaw).trim() === "" ? null : parseBrNumber(saleRaw);
    if (saleRaw !== undefined && String(saleRaw).trim() !== "" && salePrice === null)
      errors.push("preço de venda inválido");
    if (salePrice !== null && salePrice < 0) errors.push("preço de venda negativo");

    const categoryRaw = normalizeText(String(get("category") ?? ""));
    return {
      line,
      sku: String(get("sku") ?? "").trim(),
      name,
      barcode: String(get("barcode") ?? "").replace(/\D/g, ""),
      category: CATEGORY_ALIASES[categoryRaw] || "PECA",
      qty,
      costPrice,
      salePrice,
      errors,
    };
  });

  if (rows.length === 0) {
    return { ok: false, error: "Nenhum produto encontrado na planilha." };
  }
  return { ok: true, rows };
}

/** Parser CSV tolerante: separador ; ou , detectado, aspas e BOM. */
export function parseCsv(text: string): unknown[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const delimiter = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}
