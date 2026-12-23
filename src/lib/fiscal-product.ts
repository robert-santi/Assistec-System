// Conformidade fiscal do item e do destinatário (NF-e/NFC-e).
// Funções puras, sem banco: usadas no cadastro, no estoque e antes de
// emitir, para o erro aparecer na tela — não como rejeição da SEFAZ.

export const onlyDigits = (v: string | null | undefined) =>
  (v || "").replace(/\D/g, "");

function checkDigits(doc: string, weights: number[]) {
  const sum = weights.reduce((s, w, i) => s + Number(doc[i]) * w, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function validCpf(v: string | null | undefined) {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  return (
    checkDigits(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[9]) &&
    checkDigits(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[10])
  );
}

export function validCnpj(v: string | null | undefined) {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  return (
    checkDigits(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) &&
    checkDigits(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13])
  );
}

/** CPF/CNPJ do consumidor é OPCIONAL na NFC-e; se informado, tem que ser válido. */
export function validRecipientDocument(v: string | null | undefined) {
  const d = onlyDigits(v);
  if (!d) return true;
  return d.length === 11 ? validCpf(d) : d.length === 14 && validCnpj(d);
}

export function validGtin(v: string | null | undefined) {
  const raw = (v || "").trim().toUpperCase();
  if (!raw || raw === "SEM GTIN") return true;
  const d = onlyDigits(raw);
  if (![8, 12, 13, 14].includes(d.length) || d.length !== raw.length) return false;
  let sum = 0;
  for (let i = d.length - 2, mult = 3; i >= 0; i--, mult = mult === 3 ? 1 : 3) {
    sum += Number(d[i]) * mult;
  }
  return (10 - (sum % 10)) % 10 === Number(d[d.length - 1]);
}

export type FiscalProductFields = {
  ncm?: string | null;
  cest?: string | null;
  cfop?: string | null;
  origin?: number | null;
  csosn?: string | null;
  icmsCst?: string | null;
  icmsRate?: number | null;
  fcpRate?: number | null;
  unit?: string | null;
  taxUnit?: string | null;
  taxQtyFactor?: number | null;
  barcode?: string | null;
  gtinTax?: string | null;
  pisCst?: string | null;
  pisRate?: number | null;
  cofinsCst?: string | null;
  cofinsRate?: number | null;
  ipiCst?: string | null;
  ipiRate?: number | null;
  benefitCode?: string | null;
  exTipi?: string | null;
  creditRate?: number | null;
  baseReduction?: number | null;
};

export type FiscalDefaults = {
  fiscalCrt?: number | null;
  fiscalCfop?: string | null;
  fiscalCsosn?: string | null;
  fiscalIcmsCst?: string | null;
  fiscalIcmsRate?: number | null;
  fiscalOrigin?: number | null;
  fiscalUnit?: string | null;
  fiscalTaxUnit?: string | null;
  fiscalPisCst?: string | null;
  fiscalPisRate?: number | null;
  fiscalCofinsCst?: string | null;
  fiscalCofinsRate?: number | null;
  fiscalIpiCst?: string | null;
  fiscalIpiRate?: number | null;
  fiscalCreditRate?: number | null;
  fiscalBaseReduction?: number | null;
};

/** Resolve produto + padrões da loja num item fiscal completo. */
export function resolveFiscalItem(p: FiscalProductFields | null, s: FiscalDefaults) {
  const simples = (s.fiscalCrt ?? 1) === 1 || (s.fiscalCrt ?? 1) === 2;
  return {
    ncm: onlyDigits(p?.ncm),
    cest: onlyDigits(p?.cest),
    cfop: onlyDigits(p?.cfop) || onlyDigits(s.fiscalCfop) || "5102",
    origin: p?.origin ?? s.fiscalOrigin ?? 0,
    icmsCode: simples
      ? onlyDigits(p?.csosn) || onlyDigits(s.fiscalCsosn) || "102"
      : onlyDigits(p?.icmsCst) || onlyDigits(s.fiscalIcmsCst) || "00",
    icmsRate: p?.icmsRate ?? s.fiscalIcmsRate ?? 0,
    fcpRate: p?.fcpRate ?? 0,
    unit: (p?.unit || s.fiscalUnit || "UN").toUpperCase().slice(0, 6),
    taxUnit: (p?.taxUnit || s.fiscalTaxUnit || p?.unit || s.fiscalUnit || "UN")
      .toUpperCase()
      .slice(0, 6),
    taxQtyFactor: p?.taxQtyFactor && p.taxQtyFactor > 0 ? p.taxQtyFactor : 1,
    gtin: (p?.barcode || "").trim().toUpperCase() || "SEM GTIN",
    gtinTax: (p?.gtinTax || p?.barcode || "").trim().toUpperCase() || "SEM GTIN",
    pisCst: onlyDigits(p?.pisCst) || onlyDigits(s.fiscalPisCst) || "49",
    pisRate: p?.pisRate ?? s.fiscalPisRate ?? 0,
    cofinsCst: onlyDigits(p?.cofinsCst) || onlyDigits(s.fiscalCofinsCst) || "49",
    cofinsRate: p?.cofinsRate ?? s.fiscalCofinsRate ?? 0,
    ipiCst: onlyDigits(p?.ipiCst) || onlyDigits(s.fiscalIpiCst),
    ipiRate: p?.ipiRate ?? s.fiscalIpiRate ?? 0,
    benefitCode: (p?.benefitCode || "").trim().toUpperCase(),
    exTipi: onlyDigits(p?.exTipi),
    creditRate: p?.creditRate ?? s.fiscalCreditRate ?? 0,
    baseReduction: p?.baseReduction ?? s.fiscalBaseReduction ?? 0,
  };
}

/** O que falta para o produto poder sair numa NF-e/NFC-e (vazio = pronto). */
export function productFiscalIssues(
  p: FiscalProductFields | null,
  s: FiscalDefaults
): string[] {
  const item = resolveFiscalItem(p, s);
  const issues: string[] = [];
  if (item.ncm.length !== 8) issues.push("NCM (8 dígitos)");
  if (item.cest && item.cest.length !== 7) issues.push("CEST (7 dígitos)");
  if (item.cfop.length !== 4) issues.push("CFOP (4 dígitos)");
  if (item.origin < 0 || item.origin > 8) issues.push("Origem da mercadoria (0–8)");
  const simples = (s.fiscalCrt ?? 1) === 1 || (s.fiscalCrt ?? 1) === 2;
  if (simples && item.icmsCode.length !== 3) issues.push("CSOSN (3 dígitos)");
  if (!simples && item.icmsCode.length !== 2) issues.push("CST do ICMS (2 dígitos)");
  if (!item.unit) issues.push("Unidade comercial");
  if (!item.taxUnit) issues.push("Unidade tributável");
  if (!validGtin(item.gtin)) issues.push("GTIN/EAN inválido");
  if (!validGtin(item.gtinTax)) issues.push("GTIN tributável inválido");
  if (item.pisCst.length !== 2) issues.push("CST do PIS (2 dígitos)");
  if (item.cofinsCst.length !== 2) issues.push("CST da COFINS (2 dígitos)");
  if (item.ipiCst && item.ipiCst.length !== 2) issues.push("CST do IPI (2 dígitos)");
  for (const [label, rate] of [
    ["ICMS", item.icmsRate],
    ["FCP", item.fcpRate],
    ["PIS", item.pisRate],
    ["COFINS", item.cofinsRate],
    ["IPI", item.ipiRate],
    ["Crédito Simples", item.creditRate],
    ["Redução de base", item.baseReduction],
  ] as const) {
    if (rate < 0 || rate > 100) issues.push(`Alíquota ${label} (0–100%)`);
  }
  return issues;
}
