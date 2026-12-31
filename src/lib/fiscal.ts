import fs from "fs";
import path from "path";
import https from "https";
import zlib from "zlib";
import { prisma } from "./prisma";
import { dataDir } from "./license";
import { writePrivateFileSync } from "./secure-file";
import {
  productFiscalIssues,
  resolveFiscalItem,
  translateFiscalProviderError,
  validRecipientDocument,
} from "./fiscal-product";

// Módulo fiscal opcional (desligado por padrão, homologação primeiro).
// NF-e/NFC-e de vendas via Fiscal Contora atrás de interface trocável;
// NFS-e de serviço direto na API do Emissor Nacional com o A1 local.
// Segredos (token Contora, caminho/senha do A1) ficam em arquivo local
// protegido fora do banco/backups — mesmo padrão da senha SMTP.
// Fila local: venda/OS nunca trava esperando SEFAZ/Sefin; o documento
// nasce PENDENTE e evolui por tentativas com status visível.

export type FiscalSecrets = {
  contoraToken?: string;
  a1Path?: string;
  a1Password?: string;
};

function secretsPath() {
  return path.join(dataDir(), "fiscal-config.json");
}

export function readFiscalSecrets(): FiscalSecrets {
  try {
    return JSON.parse(fs.readFileSync(secretsPath(), "utf8")) as FiscalSecrets;
  } catch {
    return {};
  }
}

export function writeFiscalSecrets(patch: FiscalSecrets) {
  const next = { ...readFiscalSecrets(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  writePrivateFileSync(secretsPath(), JSON.stringify(next, null, 2));
  return next;
}

export function fiscalSecretsForUi() {
  const s = readFiscalSecrets();
  return {
    hasContoraToken: Boolean(s.contoraToken),
    a1Path: s.a1Path || "",
    hasA1Password: Boolean(s.a1Password),
    a1ExpiresAt: a1Expiry(s),
  };
}

function loadPfx(secrets: FiscalSecrets) {
  if (!secrets.a1Path || !fs.existsSync(secrets.a1Path)) {
    throw new Error("Certificado A1 não configurado (Área Fiscal → Integração).");
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const forge = require("node-forge");
  const p12Der = fs.readFileSync(secrets.a1Path).toString("binary");
  const p12Asn1 = forge.asn1.fromDer(p12Der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, secrets.a1Password || "");
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[
    forge.pki.oids.certBag
  ];
  const keyBags = p12.getBags({
    bagType: forge.pki.oids.pkcs8ShroudedKeyBag,
  })[forge.pki.oids.pkcs8ShroudedKeyBag];
  const cert = certBags?.[0]?.cert;
  const key = keyBags?.[0]?.key;
  if (!cert || !key) throw new Error("Não foi possível ler o certificado A1 (senha?).");
  return {
    forge,
    cert,
    keyPem: forge.pki.privateKeyToPem(key),
    certPem: forge.pki.certificateToPem(cert),
    pfx: fs.readFileSync(secrets.a1Path),
  };
}

function a1Expiry(secrets: FiscalSecrets): string | null {
  try {
    if (!secrets.a1Path || !secrets.a1Password) return null;
    const { cert } = loadPfx(secrets);
    return cert.validity.notAfter.toISOString();
  } catch {
    return null;
  }
}

const digits = (v: string | null | undefined) => (v || "").replace(/\D/g, "");
const money2 = (v: number) => Math.round(v * 100) / 100;

export async function fiscalSettings() {
  return (
    (await prisma.settings.findUnique({ where: { id: "main" } })) ??
    (await prisma.settings.create({ data: { id: "main" } }))
  );
}

function assertFiscalOn(s: { fiscalEnabled: boolean }) {
  if (!s.fiscalEnabled) {
    throw new Error("Módulo fiscal desligado. Ligue em Área Fiscal → Integração.");
  }
}

function fiscalDir(docId: string) {
  const dir = path.join(dataDir(), "fiscal", docId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function saveArtifact(docId: string, name: string, data: Buffer) {
  const target = path.join(fiscalDir(docId), name);
  fs.writeFileSync(target, data);
  return target;
}

// ---------- Interface de provedor (trocável) ----------

export type FiscalIssueResult = {
  status: string;
  externalId?: string;
  accessKey?: string;
  protocol?: string;
  rejectionReason?: string;
};

export interface FiscalProvider {
  testConnection(): Promise<string>;
  issue(docId: string): Promise<FiscalIssueResult>;
  refresh(docId: string): Promise<FiscalIssueResult>;
  cancel(docId: string, reason: string): Promise<FiscalIssueResult>;
}

// ---------- Contora (NF-e / NFC-e) ----------

const CONTORA_BASE = "https://fiscal.contora.com.br/api/v1";
const PAYMENT_CODES: Record<string, string> = {
  DINHEIRO: "01",
  CREDITO: "03",
  DEBITO: "04",
  PIX: "17",
  EM_ABERTO: "99",
};

async function contoraFetch(
  pathname: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {}
) {
  const secrets = readFiscalSecrets();
  if (!secrets.contoraToken) {
    throw new Error("Token da Contora não configurado (Área Fiscal → Integração).");
  }
  const s = await fiscalSettings();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secrets.contoraToken}`,
    "Content-Type": "application/json",
  };
  const cnpj = digits(s.document);
  if (cnpj) headers["X-Company-Document"] = cnpj;
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const res = await fetch(`${CONTORA_BASE}${pathname}`, {
    method: init.method || "GET",
    headers,
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* resposta não-JSON vira erro abaixo */
  }
  if (!res.ok) {
    const msg =
      (json.message as string) ||
      (json.error as string) ||
      `Contora respondeu ${res.status}.`;
    throw new Error(translateFiscalProviderError(msg));
  }
  return json;
}

function contoraStatus(data: Record<string, unknown>): FiscalIssueResult {
  const status = String(data.status || "");
  const processing = String(data.processing_status || "");
  const map: Record<string, string> = {
    authorized: "AUTORIZADA",
    cancelled: "CANCELADA",
    error: "REJEITADA",
    failed: "ERRO",
  };
  return {
    status:
      map[status] ||
      (["queued", "processing"].includes(processing) ? "PROCESSANDO" : "PROCESSANDO"),
    externalId: data.id ? String(data.id) : undefined,
    accessKey: data.access_key
      ? String(data.access_key)
      : data.chave
        ? String(data.chave)
        : undefined,
    protocol: data.protocol ? String(data.protocol) : undefined,
    rejectionReason: (() => {
      const raw =
        (data.rejection_reason as string) ||
        (data.error_message as string) ||
        (data.message as string) ||
        undefined;
      return raw ? translateFiscalProviderError(raw) : undefined;
    })(),
  };
}

async function contoraArtifacts(docId: string, externalId: string) {
  try {
    const json = await contoraFetch(`/nfe/drafts/${externalId}/artifacts`);
    const data = (json.data || json) as Record<string, unknown>;
    const items: Record<string, unknown>[] = Array.isArray(data)
      ? (data as Record<string, unknown>[])
      : Array.isArray(data.artifacts)
        ? (data.artifacts as Record<string, unknown>[])
        : [data];
    const patch: { xmlPath?: string; pdfPath?: string; eventXmlPath?: string } = {};
    for (const item of items) {
      const kind = String(item.type || item.kind || item.name || "").toLowerCase();
      let buf: Buffer | null = null;
      if (typeof item.content === "string" && item.content) {
        buf = item.encoding === "base64" || /^[A-Za-z0-9+/=]+$/.test(item.content.slice(0, 64))
          ? Buffer.from(item.content, "base64")
          : Buffer.from(item.content, "utf8");
      } else if (typeof item.url === "string" && item.url) {
        const secrets = readFiscalSecrets();
        const res = await fetch(item.url, {
          headers: { Authorization: `Bearer ${secrets.contoraToken}` },
          signal: AbortSignal.timeout(30000),
        });
        if (res.ok) buf = Buffer.from(await res.arrayBuffer());
      }
      if (!buf) continue;
      if (kind.includes("cancel") || kind.includes("correction") || kind.includes("event")) {
        patch.eventXmlPath = saveArtifact(docId, "evento.xml", buf);
      } else if (kind.includes("pdf") || kind.includes("danfe")) {
        patch.pdfPath = saveArtifact(docId, "danfe.pdf", buf);
      } else if (kind.includes("xml")) {
        patch.xmlPath = saveArtifact(docId, "nota.xml", buf);
      }
    }
    if (Object.keys(patch).length) {
      await prisma.fiscalDocument.update({ where: { id: docId }, data: patch });
    }
  } catch {
    // Artefato indisponível agora não derruba a autorização; o botão
    // "Atualizar status" tenta baixar de novo.
  }
}

export const contoraProvider: FiscalProvider = {
  async testConnection() {
    const s = await fiscalSettings();
    assertFiscalOn(s);
    // Build sem assinatura de rascunho mínimo valida token/empresa sem
    // consumir evento de autorização nem falar com a SEFAZ.
    const draft = await contoraFetch("/nfe/drafts", {
      method: "POST",
      idempotencyKey: `teste-conexao-${s.fiscalEnv}`,
      body: {
        document_type: "nfce",
        series: s.fiscalNfceSeries,
        number: 999999,
        payload: {
          nature_operation: "Venda de mercadoria",
          operation_type: "saida",
          consumer_final: true,
          presence_indicator: 1,
          items: [
            {
              code: "TESTE",
              name: "Produto de teste de conexão",
              ncm: "85176259",
              cfop: s.fiscalCfop || "5102",
              unit: "UN",
              quantity: 1,
              unit_price: 1,
              taxes: {
                icms: { code: s.fiscalCsosn || "102", origin: 0, aliquot: 0 },
                pis: { code: s.fiscalPisCst || "49", aliquot: 0 },
                cofins: { code: s.fiscalCofinsCst || "49", aliquot: 0 },
              },
            },
          ],
          payments: [{ method: "01", amount: 1 }],
        },
      },
    });
    const data = (draft.data || {}) as Record<string, unknown>;
    if (data.id) {
      await contoraFetch(`/nfe/drafts/${data.id}/build`, {
        method: "POST",
        body: { sign: false },
      });
    }
    return `Conexão com a Contora OK (${s.fiscalEnv}). Rascunho de teste validado sem emitir nota.`;
  },

  async issue(docId) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    const s = await fiscalSettings();
    const payload = await buildContoraPayload(doc, s);
    let externalId = doc.externalId;
    if (!externalId) {
      const draft = await contoraFetch("/nfe/drafts", {
        method: "POST",
        idempotencyKey: doc.idempotencyKey,
        body: {
          document_type: doc.type === "NFE" ? "nfe" : "nfce",
          series: doc.series,
          number: doc.number,
          payload,
        },
      });
      const data = (draft.data || {}) as Record<string, unknown>;
      externalId = data.id ? String(data.id) : null;
      if (!externalId) throw new Error("Contora não devolveu o id do rascunho.");
      await prisma.fiscalDocument.update({
        where: { id: docId },
        data: { externalId },
      });
      // Pré-validação barata: build sem assinatura não consome autorização.
      await contoraFetch(`/nfe/drafts/${externalId}/build`, {
        method: "POST",
        body: { sign: false },
      });
    }
    const dispatched = await contoraFetch(`/nfe/drafts/${externalId}/dispatch`, {
      method: "POST",
      body: { action: "authorize" },
    });
    return contoraStatus((dispatched.data || {}) as Record<string, unknown>);
  },

  async refresh(docId) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    if (!doc.externalId) return { status: doc.status };
    const json = await contoraFetch(`/nfe/drafts/${doc.externalId}/status`);
    const result = contoraStatus((json.data || {}) as Record<string, unknown>);
    if (result.status === "AUTORIZADA" || result.status === "CANCELADA") {
      await contoraArtifacts(docId, doc.externalId);
    }
    return result;
  },

  async cancel(docId, reason) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    if (!doc.externalId) throw new Error("Documento sem referência na Contora.");
    const json = await contoraFetch(`/nfe/drafts/${doc.externalId}/cancel`, {
      method: "POST",
      body: { reason },
    });
    return { ...contoraStatus((json.data || {}) as Record<string, unknown>), status: "PROCESSANDO" };
  },
};

async function buildContoraPayload(
  doc: { type: string; saleId: string | null; workOrderId: string | null; recipientDocument?: string | null; recipientName?: string | null },
  s: Awaited<ReturnType<typeof fiscalSettings>>
) {
  let items: Record<string, unknown>[] = [];
  let total = 0;
  let paymentMethod = "PIX";
  let salePayments: { method: string; amount: number }[] = [];
  let customer: { name: string; document: string; email: string | null; street: string | null; number: string | null; neighborhood: string | null; city: string | null; state: string | null; zip: string | null; ie: string | null } | null = null;

  const itemFrom = (
    p: Parameters<typeof resolveFiscalItem>[0] & { sku: string } | null,
    description: string,
    qty: number,
    unitPrice: number
  ) => {
    const issues = productFiscalIssues(p, s);
    if (issues.length) {
      throw new Error(
        `Produto "${description}" incompleto para emitir: falta ${issues.join(", ")}. Complete no Estoque (seção Fiscal) ou nos padrões da loja.`
      );
    }
    const f = resolveFiscalItem(p, s);
    const simples = s.fiscalCrt === 1 || s.fiscalCrt === 2;
    return {
      code: p?.sku || "ITEM",
      name: description.slice(0, 120),
      ncm: f.ncm,
      ...(f.cest ? { cest: f.cest } : {}),
      ...(f.benefitCode ? { tax_benefit_code: f.benefitCode } : {}),
      cfop: f.cfop,
      unit: f.unit,
      quantity: qty,
      unit_price: money2(unitPrice),
      taxes: {
        icms: {
          code: f.icmsCode,
          origin: f.origin,
          aliquot: f.icmsRate,
          ...(simples && f.creditRate > 0 ? { credit_rate: f.creditRate } : {}),
          ...(f.baseReduction > 0 ? { base_reduction: f.baseReduction } : {}),
          ...(!simples && f.fcpRate > 0 ? { fcp_aliquot: f.fcpRate } : {}),
        },
        pis: { code: f.pisCst, aliquot: f.pisRate },
        cofins: { code: f.cofinsCst, aliquot: f.cofinsRate },
        ...(f.ipiCst ? { ipi: { code: f.ipiCst, aliquot: f.ipiRate } } : {}),
      },
    };
  };

  if (doc.saleId) {
    const sale = await prisma.sale.findUniqueOrThrow({
      where: { id: doc.saleId },
      include: {
        items: { include: { product: true } },
        payments: { select: { method: true, amount: true } },
      },
    });
    paymentMethod = sale.paymentMethod;
    salePayments = sale.payments;
    total = sale.total;
    items = sale.items.map((i) =>
      itemFrom(i.product, i.description, i.qty, i.unitPrice)
    );
    if (sale.discount > 0 && items.length) {
      items[0] = { ...items[0], discount: money2(sale.discount) };
    }
    if (sale.customerId) {
      customer = await prisma.customer.findUnique({ where: { id: sale.customerId } });
    }
  } else if (doc.workOrderId) {
    const os = await prisma.workOrder.findUniqueOrThrow({
      where: { id: doc.workOrderId },
      include: { items: { include: { product: true } }, customer: true },
    });
    customer = os.customer;
    const parts = os.items.filter((i) => i.type === "PECA");
    if (!parts.length) throw new Error("OS sem peça vendida separada: a OS fatura o serviço inteiro — emita a NFS-e. Peça interna não vai para nota.");
    items = parts.map((i) => itemFrom(i.product, i.description, i.qty, i.unitPrice));
    total = money2(parts.reduce((sum, i) => sum + i.qty * i.unitPrice, 0));
    paymentMethod = "PIX";
  } else {
    throw new Error("Documento fiscal sem venda/OS de origem.");
  }

  const payload: Record<string, unknown> = {
    nature_operation: "Venda de mercadoria",
    operation_type: "saida",
    consumer_final: true,
    presence_indicator: 1,
    items,
    // Pagamento múltiplo do PDV vai forma a forma; venda antiga/OS
    // segue com a forma única gravada.
    payments: salePayments.length
      ? salePayments.map((pay) => ({
          method: PAYMENT_CODES[pay.method] || "99",
          ...(PAYMENT_CODES[pay.method] ? {} : { description: pay.method }),
          amount: money2(pay.amount),
        }))
      : [
          {
            method: PAYMENT_CODES[paymentMethod] || "99",
            ...(PAYMENT_CODES[paymentMethod] ? {} : { description: paymentMethod }),
            amount: money2(total),
          },
        ],
  };
  // CPF/CNPJ informado na tela de emissão manda; vazio = sem CPF na nota
  // (NFC-e de consumidor não exige identificação, igual mercado).
  const recipientDoc = digits(doc.recipientDocument);
  if (recipientDoc && !validRecipientDocument(recipientDoc)) {
    throw new Error("CPF/CNPJ informado na emissão é inválido — confira os dígitos ou emita sem CPF.");
  }
  if (doc.type === "NFE") {
    if (!customer || !(recipientDoc || digits(customer.document))) {
      throw new Error("NF-e exige cliente identificado com CPF/CNPJ e endereço.");
    }
    payload.recipient = {
      name: doc.recipientName || customer.name,
      document: recipientDoc || digits(customer.document),
      state_registration_indicator: customer.ie ? 1 : 9,
      ...(customer.ie ? { state_registration: digits(customer.ie) } : {}),
      ...(customer.email ? { email: customer.email } : {}),
      address: {
        street: customer.street || "Sem endereço",
        number: customer.number || "S/N",
        district: customer.neighborhood || "Centro",
        city_name: customer.city || s.city,
        city_code: s.fiscalCityCode,
        state_code: customer.state || s.state,
        postal_code: digits(customer.zip) || digits(s.zip),
      },
    };
  } else if (recipientDoc) {
    payload.recipient = {
      name: doc.recipientName || customer?.name || "Consumidor",
      document: recipientDoc,
      state_registration_indicator: 9,
    };
  }
  return payload;
}

// ---------- NFS-e Nacional (Emissor Nacional / Sefin) ----------

function xmlEscape(v: string) {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildDpsXml(input: {
  env: string;
  series: number;
  number: number;
  cityCode: string;
  providerDoc: string;
  providerIm: string;
  takerDoc: string;
  takerName: string;
  serviceCode: string;
  nbs: string;
  description: string;
  amount: number;
  issRate: number;
  layoutVersion: string;
}) {
  const tpAmb = input.env === "producao" ? "1" : "2";
  const doc = digits(input.providerDoc);
  const docType = doc.length === 14 ? "2" : "1";
  const id =
    "DPS" +
    input.cityCode.padStart(7, "0") +
    docType +
    doc.padStart(14, "0") +
    String(input.series).padStart(5, "0") +
    String(input.number).padStart(15, "0");
  const now = new Date(Date.now() - 60000);
  const dhEmi = now.toISOString().replace(/\.\d{3}Z$/, "-03:00");
  const dCompet = dhEmi.slice(0, 10);
  const taker = digits(input.takerDoc);
  const xml =
    `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="${input.layoutVersion}">` +
    `<infDPS Id="${id}">` +
    `<tpAmb>${tpAmb}</tpAmb><dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>AssistecSystem-0.1.17</verAplic>` +
    `<serie>${input.series}</serie><nDPS>${input.number}</nDPS>` +
    `<dCompet>${dCompet}</dCompet><tpEmit>1</tpEmit>` +
    `<cLocEmi>${input.cityCode}</cLocEmi>` +
    `<prest>${doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`}` +
    (input.providerIm ? `<IM>${xmlEscape(input.providerIm)}</IM>` : "") +
    `<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>` +
    (taker
      ? `<toma>${taker.length === 14 ? `<CNPJ>${taker}</CNPJ>` : `<CPF>${taker}</CPF>`}<xNome>${xmlEscape(input.takerName.slice(0, 150))}</xNome></toma>`
      : "") +
    `<serv><locPrest><cLocPrestacao>${input.cityCode}</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${digits(input.serviceCode).padStart(6, "0")}</cTribNac>` +
    `<xDescServ>${xmlEscape(input.description.slice(0, 2000))}</xDescServ>` +
    (input.nbs ? `<cNBS>${digits(input.nbs)}</cNBS>` : "") +
    `</cServ></serv>` +
    `<valores><vServPrest><vServ>${input.amount.toFixed(2)}</vServ></vServPrest>` +
    `<trib><tribMun><tribISSQN>1</tribISSQN>` +
    (input.issRate > 0 ? `<pAliq>${input.issRate.toFixed(2)}</pAliq>` : "") +
    `<tpRetISSQN>1</tpRetISSQN></tribMun>` +
    `<totTrib><indTotTrib>0</indTotTrib></totTrib></trib></valores>` +
    `</infDPS></DPS>`;
  return { xml, id };
}

function signXml(xml: string, referenceId: string, secrets: FiscalSecrets) {
  const { keyPem, certPem } = loadPfx(secrets);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { SignedXml } = require("xml-crypto");
  const sig = new SignedXml({
    privateKey: keyPem,
    publicCert: certPem,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  });
  sig.addReference({
    xpath: `//*[@Id='${referenceId}']`,
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    ],
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
  });
  sig.computeSignature(xml);
  return `<?xml version="1.0" encoding="UTF-8"?>${sig.getSignedXml()}`;
}

function nfseBase(env: string) {
  return env === "producao"
    ? "https://sefin.nfse.gov.br/SefinNacional"
    : "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";
}

function nfseRequest(
  env: string,
  method: string,
  pathname: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  const secrets = readFiscalSecrets();
  const { pfx } = loadPfx(secrets);
  const url = new URL(nfseBase(env) + pathname);
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method,
        pfx,
        passphrase: secrets.a1Password || "",
        headers: {
          "Content-Type": "application/json",
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
        },
        timeout: 30000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c as Buffer));
        res.on("end", () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {}
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Sefin Nacional não respondeu a tempo.")));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const gzipB64 = (xml: string) => zlib.gzipSync(Buffer.from(xml, "utf8")).toString("base64");
const gunzipB64 = (b64: string) => zlib.gunzipSync(Buffer.from(b64, "base64"));

function nfseRejections(json: Record<string, unknown>): string | undefined {
  const erros = (json.erros || json.errors || json.mensagens) as
    | Record<string, unknown>[]
    | undefined;
  if (Array.isArray(erros) && erros.length) {
    return erros
      .map((e) => `${e.Codigo || e.codigo || ""} ${e.Descricao || e.descricao || e.mensagem || ""}`.trim())
      .join("; ")
      .slice(0, 500);
  }
  return (json.mensagem as string) || undefined;
}

export const nfseNacionalProvider: FiscalProvider = {
  async testConnection() {
    const s = await fiscalSettings();
    assertFiscalOn(s);
    if (!s.fiscalCityCode) throw new Error("Informe o código IBGE do município (Área Fiscal → Integração).");
    const code = digits(s.fiscalServiceCode) || "140101";
    const { status, json } = await nfseRequest(
      s.fiscalEnv,
      "GET",
      `/parametros_municipais/${s.fiscalCityCode}/${code}`
    );
    if (status >= 400) {
      throw new Error(
        `Sefin Nacional respondeu ${status}: ${nfseRejections(json) || "confira município/código de serviço e o certificado."}`
      );
    }
    return `Conexão com a Sefin Nacional OK (${s.fiscalEnv === "producao" ? "produção" : "Produção Restrita"}).`;
  },

  async issue(docId) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    const s = await fiscalSettings();
    if (!s.fiscalServiceCode) {
      throw new Error("Informe o código de serviço (cTribNac) em Área Fiscal → Integração — confirme com o contador.");
    }
    if (!s.fiscalCityCode) throw new Error("Informe o código IBGE do município em Área Fiscal → Integração.");
    let description = "Serviço de reparo";
    let amount = doc.total;
    let takerDoc = "";
    let takerName = "";
    if (doc.workOrderId) {
      const os = await prisma.workOrder.findUniqueOrThrow({
        where: { id: doc.workOrderId },
        include: { customer: true, device: true, items: true },
      });
      // NFS-e fatura o serviço inteiro da OS (ex.: "Troca de tela
      // Samsung Xxx"); peça interna fica fora da nota e do valor.
      const services = os.items
        .filter((i) => i.type === "SERVICO")
        .map((i) => i.description)
        .filter(Boolean);
      description = services.length
        ? `${services.join("; ")} — ${os.device.brand} ${os.device.model} (OS ${os.number})`
        : `Reparo ${os.device.brand} ${os.device.model} — OS ${os.number}: ${os.solution || os.reportedIssue}`;
      amount =
        os.laborTotal > 0
          ? os.laborTotal
          : Math.max(0, os.total - os.partsTotal);
      takerDoc = digits(doc.recipientDocument) || os.customer.document;
      takerName = doc.recipientName || os.customer.name;
    }
    const { xml, id } = buildDpsXml({
      env: s.fiscalEnv,
      series: doc.series,
      number: doc.number,
      cityCode: s.fiscalCityCode,
      providerDoc: s.document,
      providerIm: s.im,
      takerDoc,
      takerName,
      serviceCode: s.fiscalServiceCode,
      nbs: s.fiscalNbs,
      description,
      amount: money2(amount),
      issRate: s.fiscalIssRate,
      // Produção Restrita exige leiaute mais novo; produção aceita 1.01.
      layoutVersion: s.fiscalEnv === "producao" ? "1.01" : "1.02",
    });
    // Grava a DPS e o id antes de enviar: em falha de rede, consulta-se
    // a DPS em vez de renumerar e duplicar a nota.
    saveArtifact(docId, "dps.xml", Buffer.from(xml, "utf8"));
    await prisma.fiscalDocument.update({
      where: { id: docId },
      data: { externalId: id, total: money2(amount) },
    });
    const signed = signXml(xml, id, readFiscalSecrets());
    const { status, json } = await nfseRequest(s.fiscalEnv, "POST", "/nfse", {
      dpsXmlGZipB64: gzipB64(signed),
    });
    if (status === 201 || status === 200) {
      const chave = String(json.chaveAcesso || "");
      if (typeof json.nfseXmlGZipB64 === "string") {
        const xmlBuf = gunzipB64(json.nfseXmlGZipB64);
        const xmlPath = saveArtifact(docId, "nota.xml", xmlBuf);
        const pdfPath = await renderDanfse(docId, xmlBuf.toString("utf8"), chave);
        await prisma.fiscalDocument.update({
          where: { id: docId },
          data: { xmlPath, pdfPath },
        });
      }
      return { status: "AUTORIZADA", externalId: id, accessKey: chave || undefined };
    }
    return {
      status: "REJEITADA",
      externalId: id,
      rejectionReason: nfseRejections(json) || `Sefin Nacional respondeu ${status}.`,
    };
  },

  async refresh(docId) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    const s = await fiscalSettings();
    if (doc.accessKey) {
      const { status, json } = await nfseRequest(s.fiscalEnv, "GET", `/nfse/${doc.accessKey}`);
      if (status === 200) return { status: doc.status, accessKey: doc.accessKey };
      return { status: doc.status, rejectionReason: nfseRejections(json) };
    }
    if (doc.externalId) {
      const { status, json } = await nfseRequest(s.fiscalEnv, "GET", `/dps/${doc.externalId}`);
      const chave = String(json.chaveAcesso || "");
      if (status === 200 && chave) {
        return { status: "AUTORIZADA", accessKey: chave, externalId: doc.externalId };
      }
    }
    return { status: doc.status };
  },

  async cancel(docId, reason) {
    const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
    const s = await fiscalSettings();
    if (!doc.accessKey) throw new Error("NFS-e sem chave de acesso para cancelar.");
    const tpAmb = s.fiscalEnv === "producao" ? "1" : "2";
    const docDigits = digits(s.document);
    const id = `PRE${doc.accessKey}101101`;
    const now = new Date(Date.now() - 60000).toISOString().replace(/\.\d{3}Z$/, "-03:00");
    const xml =
      `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">` +
      `<infPedReg Id="${id}"><tpAmb>${tpAmb}</tpAmb><verAplic>AssistecSystem-0.1.17</verAplic>` +
      `<dhEvento>${now}</dhEvento>` +
      (docDigits.length === 14 ? `<CNPJAutor>${docDigits}</CNPJAutor>` : `<CPFAutor>${docDigits}</CPFAutor>`) +
      `<chNFSe>${doc.accessKey}</chNFSe>` +
      `<e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo>` +
      `<xMotivo>${xmlEscape(reason.slice(0, 255))}</xMotivo></e101101>` +
      `</infPedReg></pedRegEvento>`;
    const signed = signXml(xml, id, readFiscalSecrets());
    const { status, json } = await nfseRequest(
      s.fiscalEnv,
      "POST",
      `/nfse/${doc.accessKey}/eventos`,
      { pedidoRegistroEventoXmlGZipB64: gzipB64(signed) }
    );
    if (status === 201 || status === 200) {
      if (typeof json.eventoXmlGZipB64 === "string") {
        const eventXmlPath = saveArtifact(docId, "evento.xml", gunzipB64(json.eventoXmlGZipB64));
        await prisma.fiscalDocument.update({ where: { id: docId }, data: { eventXmlPath } });
      }
      return { status: "CANCELADA" };
    }
    throw new Error(nfseRejections(json) || `Sefin Nacional respondeu ${status} no cancelamento.`);
  },
};

async function renderDanfse(docId: string, xml: string, chave: string) {
  // DANFSe renderizado localmente a partir do XML autorizado (a API de
  // DANFSe do governo foi descontinuada — NT 008/2026).
  const pick = (tag: string) =>
    xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1] || "";
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const lines: [string, string][] = [
    ["DANFSe — Documento Auxiliar da NFS-e", ""],
    ["Chave de acesso", chave || pick("chNFSe")],
    ["Número da NFS-e", pick("nNFSe")],
    ["Prestador (CNPJ)", pick("CNPJ")],
    ["Tomador", pick("xNome")],
    ["Descrição do serviço", pick("xDescServ").slice(0, 90)],
    ["Valor do serviço", pick("vServ") ? `R$ ${pick("vServ")}` : ""],
    ["Competência", pick("dCompet")],
    ["", "Documento gerado pelo Assistec System a partir do XML autorizado."],
    ["", "O XML guardado no programa é o documento fiscal oficial."],
  ];
  let y = 790;
  for (const [label, value] of lines) {
    page.drawText(label, { x: 48, y, size: label.startsWith("DANFSe") ? 15 : 10, font: bold });
    if (value) page.drawText(value.slice(0, 95), { x: 48, y: y - 15, size: 10, font });
    y -= value ? 42 : 30;
  }
  return saveArtifact(docId, "danfse.pdf", Buffer.from(await pdf.save()));
}

// ---------- Fila / orquestração ----------

function providerFor(type: string): FiscalProvider {
  return type === "NFSE" ? nfseNacionalProvider : contoraProvider;
}

export async function createFiscalDocument(input: {
  type: "NFE" | "NFCE" | "NFSE";
  saleId?: string;
  workOrderId?: string;
  customerId?: string;
  recipientDocument?: string;
  recipientName?: string;
  total: number;
  createdById: string;
}) {
  const s = await fiscalSettings();
  assertFiscalOn(s);
  const idempotencyKey = `${input.type.toLowerCase()}-${input.saleId || input.workOrderId}-${s.fiscalEnv}`;
  const existing = await prisma.fiscalDocument.findUnique({
    where: { idempotencyKey },
  });
  if (existing && existing.status !== "REJEITADA" && existing.status !== "ERRO") {
    return existing;
  }
  const series =
    input.type === "NFE"
      ? s.fiscalNfeSeries
      : input.type === "NFCE"
        ? s.fiscalNfceSeries
        : s.fiscalDpsSeries;
  // Número reservado em transação antes de qualquer envio.
  const doc = await prisma.$transaction(async (tx) => {
    const field =
      input.type === "NFE"
        ? "nextNfeNumber"
        : input.type === "NFCE"
          ? "nextNfceNumber"
          : "nextDpsNumber";
    const updated = await tx.settings.update({
      where: { id: "main" },
      data: { [field]: { increment: 1 } },
      select: { [field]: true } as Record<string, boolean>,
    });
    const number = (updated as unknown as Record<string, number>)[field] - 1;
    if (existing) {
      return tx.fiscalDocument.update({
        where: { id: existing.id },
        data: {
          recipientDocument: input.recipientDocument || null,
          recipientName: input.recipientName || null,
          status: "PENDENTE",
          series,
          number,
          rejectionReason: null,
          externalId: null,
          attempts: 0,
        },
      });
    }
    return tx.fiscalDocument.create({
      data: {
        type: input.type,
        environment: s.fiscalEnv,
        provider: input.type === "NFSE" ? "nfse-nacional" : "contora",
        series,
        number,
        idempotencyKey,
        saleId: input.saleId,
        workOrderId: input.workOrderId,
        customerId: input.customerId,
        recipientDocument: input.recipientDocument || null,
        recipientName: input.recipientName || null,
        total: input.total,
        createdById: input.createdById,
      },
    });
  });
  return doc;
}

export async function processFiscalDocument(docId: string) {
  const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
  try {
    const result = await providerFor(doc.type).issue(docId);
    return prisma.fiscalDocument.update({
      where: { id: docId },
      data: {
        status: result.status,
        externalId: result.externalId ?? doc.externalId,
        accessKey: result.accessKey ?? doc.accessKey,
        protocol: result.protocol ?? doc.protocol,
        rejectionReason: result.rejectionReason ?? null,
        attempts: { increment: 1 },
        authorizedAt: result.status === "AUTORIZADA" ? new Date() : doc.authorizedAt,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Falha ao emitir.";
    return prisma.fiscalDocument.update({
      where: { id: docId },
      data: {
        status: "ERRO",
        rejectionReason: message.slice(0, 500),
        attempts: { increment: 1 },
        nextRetryAt: new Date(Date.now() + 5 * 60000),
      },
    });
  }
}

export async function refreshFiscalDocument(docId: string) {
  const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
  const result = await providerFor(doc.type).refresh(docId);
  return prisma.fiscalDocument.update({
    where: { id: docId },
    data: {
      status: result.status,
      accessKey: result.accessKey ?? doc.accessKey,
      protocol: result.protocol ?? doc.protocol,
      rejectionReason: result.rejectionReason ?? doc.rejectionReason,
      authorizedAt:
        result.status === "AUTORIZADA" && !doc.authorizedAt ? new Date() : doc.authorizedAt,
      cancelledAt:
        result.status === "CANCELADA" && !doc.cancelledAt ? new Date() : doc.cancelledAt,
    },
  });
}

export async function cancelFiscalDocument(docId: string, reason: string) {
  const doc = await prisma.fiscalDocument.findUniqueOrThrow({ where: { id: docId } });
  if (doc.status !== "AUTORIZADA") throw new Error("Só nota autorizada pode ser cancelada.");
  if (reason.trim().length < 15) {
    throw new Error("Justificativa do cancelamento precisa de pelo menos 15 caracteres.");
  }
  const result = await providerFor(doc.type).cancel(docId, reason.trim());
  return prisma.fiscalDocument.update({
    where: { id: docId },
    data: {
      status: result.status,
      cancelledAt: result.status === "CANCELADA" ? new Date() : doc.cancelledAt,
    },
  });
}
