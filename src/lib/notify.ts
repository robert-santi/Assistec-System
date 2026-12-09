import { OS_STATUS, type OsStatus } from "@/lib/constants";

export function customerStatusMessage(opts: {
  firstName: string;
  number: string;
  device: string;
  status: string;
  trackUrl: string;
  reviewUrl?: string;
}) {
  const { firstName, number, device, status, trackUrl, reviewUrl } = opts;
  const label = OS_STATUS[status as OsStatus]?.label || status;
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
  let msg = `Olá ${firstName}, aqui é da Assistec System. ${line}`;
  if (status !== "ENTREGUE") msg += `\n\nAcompanhe: ${trackUrl}`;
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
  trackUrl: string;
  days: number;
}) {
  const dias = opts.days <= 0 ? "hoje" : opts.days === 1 ? "há 1 dia" : `há ${opts.days} dias`;
  return `Olá ${opts.firstName}, aqui é da Assistec System. O orçamento do ${opts.device} (${opts.number}) está pronto ${dias} — ${opts.totalLabel}. Pode autorizar o reparo por aqui.\n\nAcompanhe: ${opts.trackUrl}`;
}

export function reviewMessage(opts: {
  firstName: string;
  number: string;
  device: string;
  reviewUrl: string;
}) {
  return `Olá ${opts.firstName}, aqui é da Assistec System. Obrigado pela confiança! Se o serviço ficou bom, uma avaliação no Google nos ajuda muito:\n${opts.reviewUrl}`;
}
