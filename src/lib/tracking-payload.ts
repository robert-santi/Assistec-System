// Payload público do Acompanhar OS v2 (Parte 2, 27/12/2026).
//
// Módulo PURO (sem banco/rede) para poder ser testado com dados
// fictícios: monta exatamente os campos que podem subir para a nuvem
// e aparecer na página do cliente. Whitelist fechada — qualquer campo
// novo precisa entrar aqui, na sanitização da Edge Function
// (supabase/functions/tracking) e nos testes, ao mesmo tempo.
//
// Sobe: código, status/etapa, primeiro nome do cliente, aparelho
// (marca/modelo/tipo/cor), IMEI mascarado (só 4 últimos dígitos),
// acessórios, defeito informado, previsão, loja (nome/logo/telefone/
// endereço/horário) e expiração do link.
// NUNCA sobe: senha do aparelho, preço/total, foto, CPF/CNPJ,
// telefone/email do cliente, diagnóstico interno, observações
// internas e custo/peça interna.

export const TRACKING_PAYLOAD_VERSION = 2;

/** Link vale 90 dias depois da entrega ou do cancelamento. */
export const TRACKING_EXPIRY_DAYS = 90;

/** Logo da loja só sobe se for pequena (vai uma vez por chamada, no
 *  bloco `shop`, nunca repetida por OS). Acima disso a página usa o
 *  ícone padrão — logo grande não pode estourar o teto da função. */
export const TRACKING_LOGO_MAX_CHARS = 48_000;

// 8 etapas da página (protótipo aprovado 27/12/2026) e onde cada
// status real do Assistec cai. ENTREGUE fecha a linha (etapa 7
// concluída); GARANTIA/CANCELADA são estados especiais sem etapa.
export const TRACKING_STAGES = [
  "Aberta",
  "Triagem",
  "Diagnóstico",
  "Aguardando aprovação",
  "Aguardando peça",
  "Em reparo",
  "Controle de qualidade",
  "Pronta",
] as const;

export const TRACKING_STATUS_STAGE: Record<string, number> = {
  ABERTA: 0,
  TRIAGEM: 1,
  DIAGNOSTICO: 2,
  AGUARDANDO_APROVACAO: 3,
  AGUARDANDO_PECA: 4,
  EM_REPARO: 5,
  CONTROLE_QUALIDADE: 6,
  PRONTA: 7,
  ENTREGUE: 7,
  GARANTIA: -1,
  CANCELADA: -1,
};

/** Título em linguagem simples por status (a página usa o mesmo mapa). */
export const TRACKING_STATUS_TITLE: Record<string, string> = {
  ABERTA: "Recebemos o aparelho",
  TRIAGEM: "Seu aparelho está em triagem",
  DIAGNOSTICO: "Estamos diagnosticando o aparelho",
  AGUARDANDO_APROVACAO: "Aguardando sua aprovação",
  AGUARDANDO_PECA: "Aguardando a peça chegar",
  EM_REPARO: "Seu aparelho está em reparo",
  CONTROLE_QUALIDADE: "Controle de qualidade em andamento",
  PRONTA: "Pronto para retirada!",
  ENTREGUE: "Aparelho entregue",
  GARANTIA: "Atendimento em garantia",
  CANCELADA: "Ordem de serviço cancelada",
};

export type TrackingShop = {
  name: string;
  phone: string;
  logo: string; // data URL pequena ou ""
  address: string;
  /** JSON compacto [[fechado,abre,fecha,almocoIni,almocoFim] x7] ou "" */
  hours: string;
};

export type TrackingOrderPayload = {
  v: number;
  token: string;
  code: string;
  status: string;
  stage: number;
  customerFirstName: string;
  deviceLabel: string;
  deviceType: string;
  deviceColor: string;
  imeiMasked: string;
  accessories: string;
  reportedIssue: string;
  forecastAt: string | null;
  expiresAt: string | null;
  updatedAt: string;
  // Loja repetida no payload gravado (a Edge Function mescla o bloco
  // `shop` da chamada em cada OS; a página antiga lia shopName/Phone).
  shopName: string;
  shopPhone: string;
  shopLogo: string;
  shopAddress: string;
  shopHours: string;
};

export type TrackingOrderInput = {
  number: string;
  status: string;
  reportedIssue: string;
  accessoriesIn: string | null;
  estimatedReadyAt: Date | null;
  deliveredAt: Date | null;
  updatedAt: Date;
  customer: { name: string };
  device: {
    type: string;
    brand: string;
    model: string;
    color: string | null;
    imei: string | null;
    accessories: string | null;
  };
};

const DEVICE_TYPE_LABEL: Record<string, string> = {
  CELULAR: "Celular",
  TABLET: "Tablet",
  NOTEBOOK: "Notebook",
  DESKTOP: "Desktop",
  ALL_IN_ONE: "All-in-one",
  CONSOLE: "Console",
  SMARTWATCH: "Smartwatch",
  OUTRO: "Aparelho",
};

function clean(value: string | null | undefined, max: number): string {
  return (value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Só o primeiro nome — sobrenome e documento nunca sobem. */
export function firstName(fullName: string | null | undefined): string {
  const first = clean(fullName, 120).split(" ")[0] || "";
  return first.slice(0, 30);
}

/** "••• ••• 4821" — só os 4 últimos dígitos; sem IMEI, vazio. */
export function maskImei(imei: string | null | undefined): string {
  const digits = (imei || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return `••• ••• ${digits.slice(-4)}`;
}

/**
 * Expiração do link: 90 dias após a entrega (deliveredAt) ou o
 * cancelamento (updatedAt da OS cancelada — é a última alteração).
 * OS em andamento não expira. GARANTIA reabre o acompanhamento.
 */
export function trackingExpiresAt(input: {
  status: string;
  deliveredAt: Date | null;
  updatedAt: Date;
}): string | null {
  const base =
    input.status === "ENTREGUE"
      ? input.deliveredAt || input.updatedAt
      : input.status === "CANCELADA"
        ? input.updatedAt
        : null;
  if (!base) return null;
  return new Date(
    base.getTime() + TRACKING_EXPIRY_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
}

export function isTrackingExpired(
  expiresAt: string | null | undefined,
  now = new Date()
): boolean {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return !Number.isNaN(t) && t <= now.getTime();
}

export function buildTrackingPayload(
  token: string,
  os: TrackingOrderInput,
  shop: TrackingShop
): TrackingOrderPayload {
  const status = clean(os.status, 32).toUpperCase();
  return {
    v: TRACKING_PAYLOAD_VERSION,
    token,
    code: clean(os.number, 32),
    status,
    stage: TRACKING_STATUS_STAGE[status] ?? -1,
    customerFirstName: firstName(os.customer.name),
    deviceLabel: clean(`${os.device.brand} ${os.device.model}`, 120),
    deviceType: DEVICE_TYPE_LABEL[clean(os.device.type, 32).toUpperCase()] || "",
    deviceColor: clean(os.device.color, 60),
    imeiMasked: maskImei(os.device.imei),
    accessories: clean(os.accessoriesIn || os.device.accessories, 200),
    reportedIssue: clean(os.reportedIssue, 500),
    forecastAt: os.estimatedReadyAt ? os.estimatedReadyAt.toISOString() : null,
    expiresAt: trackingExpiresAt(os),
    updatedAt: os.updatedAt.toISOString(),
    shopName: clean(shop.name, 120) || "Assistência técnica",
    shopPhone: clean(shop.phone, 24).replace(/[^\d+()\- ]/g, ""),
    shopLogo:
      shop.logo.startsWith("data:image/") && shop.logo.length <= TRACKING_LOGO_MAX_CHARS
        ? shop.logo
        : "",
    shopAddress: clean(shop.address, 200),
    shopHours: shop.hours.length <= 600 ? shop.hours : "",
  };
}
