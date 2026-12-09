export type NfeItem = {
  sku: string;
  barcode: string;
  name: string;
  ncm: string;
  qty: number;
  costPrice: number;
};

function tag(xml: string, name: string) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`, "i"));
  return (m?.[1] || "").trim();
}

export function parseNfeXml(xml: string): NfeItem[] {
  const dets = xml.match(/<det[\s\S]*?<\/det>/gi) || [];
  return dets
    .map((d) => {
      const ean = tag(d, "cEAN");
      return {
        sku: tag(d, "cProd") || tag(d, "cEAN"),
        barcode: !ean || ean === "SEM GTIN" ? "" : ean,
        name: tag(d, "xProd"),
        ncm: tag(d, "NCM"),
        qty: Number((tag(d, "qCom") || "0").replace(",", ".")),
        costPrice: Number((tag(d, "vUnCom") || "0").replace(",", ".")),
      };
    })
    .filter((p) => p.name && p.sku);
}

export function looksLikeXml(text: string) {
  return /<infNFe|<NFe|<nfeProc/i.test(text);
}
