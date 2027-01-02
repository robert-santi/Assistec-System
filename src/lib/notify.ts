import { branchProfile, branchStatusLabel } from "@/lib/branch";

// Mensagem ao cliente é DA LOJA, não do produto: quem assina é o nome
// fantasia cadastrado. Sem nome configurado (ou com o padrão
// "Assistec System", que conta como não configurado — mesma regra dos
// impressos), assina só "a loja", nunca a marca do programa.
function lojaLabel(shopName?: string | null) {
  const clean = (shopName || "").trim();
  return !clean || clean.toLowerCase() === "assistec system" ? "loja" : clean;
}

export function customerStatusMessage(opts: {
  firstName: string;
  number: string;
  device: string;
  status: string;
  reviewUrl?: string;
  shopName?: string | null;
  branch?: string;
}) {
  const { firstName, number, device, status, reviewUrl } = opts;
  const profile = branchProfile(opts.branch);
  const label = branchStatusLabel(profile, status);
  if (profile.id !== "ASSISTENCIA") {
    const pronto = status === "PRONTA";
    const entregue = status === "ENTREGUE";
    let msg = `Olá ${firstName}, aqui é da ${lojaLabel(opts.shopName)}. ` +
      (entregue
        ? `${profile.osSingular} ${number} (${device}) entregue. Obrigado pela confiança!`
        : pronto
          ? `${profile.osSingular} ${number} (${device}) está pronto. Pode passar na loja.`
          : `Atualização do ${profile.osSingular.toLowerCase()} ${number} (${device}): ${label.toLowerCase()}.`);
    if (entregue && reviewUrl) msg += `\n\nSe puder, avalia a gente no Google: ${reviewUrl}`;
    return msg;
  }
  const body: Record<string, string> = {
    ABERTA: `Recebemos seu ${device} (${number}).`,
    TRIAGEM: `Seu ${device} entrou na triagem (${number}).`,
    DIAGNOSTICO: `Estamos diagnosticando o ${device} (${number}).`,
    AGUARDANDO_APROVACAO: `O orçamento do ${device} (${number}) está pronto. Confira e nos avise se autoriza o reparo.`,
    AGUARDANDO_PECA: `O ${device} (${number}) está aguardando peça.`,
    EM_REPARO: `O ${device} (${number}) está em reparo.`,
    CONTROLE_QUALIDADE: `O ${device} (${number}) está na conferência final.`,
    PRONTA: `Seu ${device} (${number}) está pronto para retirada ou entrega.`,
    ENTREGUE: `Serviço do ${device} (${number}) entregue. Obrigado pela confiança!`,
    GARANTIA: `Seu ${device} (${number}) entrou em garantia.`,
    CANCELADA: `A OS ${number} foi cancelada.`,
  };
  const line = body[status] || `Atualização da ${number}: ${label}.`;
  let msg = `Olá ${firstName}, aqui é da ${lojaLabel(opts.shopName)}. ${line}`;
  if (status === "ENTREGUE" && reviewUrl) {
    msg += `\n\nSe puder, avalia a gente no Google: ${reviewUrl}`;
  }
  return msg;
}

export function followUpMessage(opts: {
  firstName: string;
  number: string;
  device: string;
  totalLabel: string;
  days: number;
  shopName?: string | null;
  branch?: string;
}) {
  const dias = opts.days <= 0 ? "hoje" : opts.days === 1 ? "há 1 dia" : `há ${opts.days} dias`;
  return `Olá ${opts.firstName}, aqui é da ${lojaLabel(opts.shopName)}. O orçamento do ${opts.device} (${opts.number}) está pronto ${dias} — ${opts.totalLabel}. Pode autorizar ${branchProfile(opts.branch).id === "ASSISTENCIA" ? "o reparo" : "por aqui"} por aqui.`;
}

export function reviewMessage(opts: {
  firstName: string;
  number: string;
  device: string;
  reviewUrl: string;
  shopName?: string | null;
}) {
  return `Olá ${opts.firstName}, aqui é da ${lojaLabel(opts.shopName)}. Obrigado pela confiança! Se o serviço ficou bom, uma avaliação no Google nos ajuda muito:\n${opts.reviewUrl}`;
}
