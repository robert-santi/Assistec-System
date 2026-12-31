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

/**
 * Traduz o erro cru do provedor fiscal (Contora/SEFAZ) para linguagem de
 * lojista: o que falta e onde arrumar. O detalhe técnico original vai no
 * fim, entre parênteses, para suporte — nunca some. Erro desconhecido
 * volta como veio, sem inventar causa.
 */
export function translateFiscalProviderError(raw: string): string {
  const msg = (raw || "").trim();
  if (!msg) return msg;
  const m = msg
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const rules: [RegExp, string][] = [
    [
      /city_code|codigo ibge|ibge do municipio|municipio.*(sem|nao|falt)/,
      "Falta o código IBGE do município da empresa. Preencha no cadastro da empresa no provedor fiscal (campo city_code) e também em Área Fiscal → Integração no Assistec — é o código de 7 dígitos da cidade, não é inscrição estadual.",
    ],
    [
      /csosn|crt\b|regime tribut|simples nacional.*(incompativel|diverg)|mei.*(incompativel|diverg)/,
      "O regime tributário da empresa e o código de imposto (CSOSN/CST) não estão combinando. Confira se o regime no cadastro da empresa no provedor é o real da loja (MEI, Simples Nacional etc.) e se o CSOSN em Área Fiscal → Padrões da loja é o do contador.",
    ],
    [
      /certificado|certificate|\ba1\b|pfx|assinatura digital/,
      "Problema com o certificado digital A1 da empresa: ele precisa estar cadastrado e válido (não vencido) no provedor fiscal para NF-e/NFC-e e no Assistec para a NFS-e. Sem A1 válido não sai nota, nem em homologação.",
    ],
    [
      /inscricao estadual|state_registration|\bie\b.*(invalid|sem|falt|nao)/,
      "Falta ou está inválida a inscrição estadual da empresa. Confira o número no cadastro da empresa no provedor fiscal — é o registro na SEFAZ do estado, diferente do CNPJ.",
    ],
    [
      /inscricao municipal|municipal_registration/,
      "Falta ou está inválida a inscrição municipal da empresa. Confira no cadastro da empresa no provedor fiscal — é o registro na prefeitura, usado na nota de serviço.",
    ],
    [
      /\bcsc\b|codigo de seguranca do contribuinte/,
      "Falta o CSC (código de segurança do contribuinte) da NFC-e. Ele é gerado no portal da SEFAZ do estado e cadastrado no provedor fiscal; sem ele a NFC-e não autoriza.",
    ],
    [
      /unauthorized|nao autorizado|token.*(invalid|expir|revogad)|401|autenticacao/,
      "O provedor fiscal recusou o acesso: o token de integração pode estar errado, vencido ou revogado. Gere um token novo no provedor e cole em Área Fiscal → Integração.",
    ],
    [
      /\bncm\b/,
      "Algum produto da nota está sem NCM válido (código de 8 dígitos da mercadoria). Corrija no cadastro do produto ou no padrão fiscal da loja, conferindo o código com o contador.",
    ],
    [
      /\bcfop\b/,
      "O CFOP da operação está faltando ou inválido (código de 4 dígitos do tipo de venda). Confira em Área Fiscal → Padrões da loja, com o contador.",
    ],
    [
      /cnae|codigo de servico|ctribnac|aliquota.*iss|\biss\b/,
      "Falta dado do serviço para a nota: código de serviço/CNAE ou alíquota de ISS. Confira em Área Fiscal → Integração e com o contador — é o dado que a prefeitura usa para o imposto do serviço.",
    ],
    [
      /homologacao|ambiente.*(producao|teste)|environment/,
      "O ambiente da nota (homologação/teste ou produção) não bate com o configurado. Confira a chave homologação × produção em Área Fiscal → Integração: nota de teste não tem valor fiscal, nota de produção vale de verdade.",
    ],
    [
      /duplicidade|ja existe|duplicate|already exists/,
      "Essa nota já foi enviada antes (duplicidade). Não emita de novo: consulte o documento na Área Fiscal para ver o status da emissão original.",
    ],
    [
      /cnpj.*(invalid|invalido)|documento.*(invalid|invalido)/,
      "O CNPJ/CPF informado está inválido. Confira os dígitos do cadastro da empresa e do cliente antes de tentar de novo.",
    ],
    [
      /timeout|timed out|indisponivel|unavailable|respondeu 5\d\d/,
      "O provedor fiscal ou a SEFAZ não respondeu a tempo. A venda/OS não trava por isso: a nota fica pendente e pode ser tentada de novo em alguns minutos.",
    ],
  ];
  for (const [pattern, plain] of rules) {
    if (pattern.test(m)) return `${plain} (detalhe técnico: ${msg})`;
  }
  return msg;
}
