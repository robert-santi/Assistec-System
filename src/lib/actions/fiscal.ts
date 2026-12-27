"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formNum, formStr, requireFinance } from "./helpers";
import {
  cancelFiscalDocument,
  contoraProvider,
  createFiscalDocument,
  fiscalSettings,
  nfseNacionalProvider,
  processFiscalDocument,
  refreshFiscalDocument,
  writeFiscalSecrets,
} from "@/lib/fiscal";
import { onlyDigits, validRecipientDocument } from "@/lib/fiscal-product";
import { hasCompletoPlan, PLAN_LOCKED_MESSAGE } from "@/lib/license";

export async function saveFiscalConfig(formData: FormData) {
  await requireFinance();
  // Módulo fiscal é recurso do plano Completo: no Essencial a tela mostra
  // o cartão travado e nem a action direta liga o módulo.
  const section = formStr(formData, "section") === "padroes" ? "padroes" : "integracao";
  if (!hasCompletoPlan()) {
    redirect(
      `/area-fiscal?aba=${section}&fiscalErro=` +
        encodeURIComponent(PLAN_LOCKED_MESSAGE)
    );
  }
  // Salvamento parcial: a Área Fiscal separa Integração e Padrões, então
  // só os campos presentes no formulário são gravados — salvar uma aba
  // nunca apaga a outra.
  const has = (key: string) => formData.has(key);
  const int = (key: string, fallback: number) => {
    const n = Math.trunc(formNum(formData, key));
    return n > 0 ? n : fallback;
  };
  const data: Record<string, unknown> = {};
  if (has("fiscalEnabled") || section === "integracao") {
    // Checkbox desmarcado não vem no FormData: na aba Integração a
    // ausência significa desligado.
    if (section === "integracao")
      data.fiscalEnabled = formStr(formData, "fiscalEnabled") === "on";
  }
  if (has("fiscalEnv")) {
    const env = formStr(formData, "fiscalEnv") === "producao" ? "producao" : "homologacao";
    if (env === "producao" && formStr(formData, "confirmProduction") !== "PRODUCAO") {
      redirect(
        "/area-fiscal?aba=integracao&fiscalErro=" +
          encodeURIComponent(
            "Para ligar produção, confirme digitando PRODUCAO. Notas de produção são reais."
          )
      );
    }
    data.fiscalEnv = env;
  }
  if (has("fiscalCrt")) data.fiscalCrt = int("fiscalCrt", 1);
  if (has("fiscalCityCode"))
    data.fiscalCityCode = formStr(formData, "fiscalCityCode").replace(/\D/g, "");
  if (has("fiscalNfeSeries")) data.fiscalNfeSeries = int("fiscalNfeSeries", 1);
  if (has("fiscalNfceSeries")) data.fiscalNfceSeries = int("fiscalNfceSeries", 1);
  if (has("fiscalDpsSeries")) data.fiscalDpsSeries = int("fiscalDpsSeries", 1);
  if (has("fiscalCsosn")) data.fiscalCsosn = formStr(formData, "fiscalCsosn") || "102";
  if (has("fiscalCfop")) data.fiscalCfop = formStr(formData, "fiscalCfop") || "5102";
  if (has("fiscalPisCst")) data.fiscalPisCst = formStr(formData, "fiscalPisCst") || "49";
  if (has("fiscalCofinsCst"))
    data.fiscalCofinsCst = formStr(formData, "fiscalCofinsCst") || "49";
  if (has("fiscalServiceCode"))
    data.fiscalServiceCode = formStr(formData, "fiscalServiceCode").replace(/\D/g, "");
  if (has("fiscalNbs")) data.fiscalNbs = formStr(formData, "fiscalNbs").replace(/\D/g, "");
  if (has("fiscalIssRate")) data.fiscalIssRate = formNum(formData, "fiscalIssRate");
  if (has("fiscalOrigin"))
    data.fiscalOrigin = Math.min(8, Math.max(0, Math.trunc(formNum(formData, "fiscalOrigin"))));
  if (has("fiscalUnit"))
    data.fiscalUnit = (formStr(formData, "fiscalUnit") || "UN").toUpperCase().slice(0, 6);
  if (has("fiscalTaxUnit"))
    data.fiscalTaxUnit = formStr(formData, "fiscalTaxUnit").toUpperCase().slice(0, 6);
  if (has("fiscalIcmsCst")) data.fiscalIcmsCst = formStr(formData, "fiscalIcmsCst") || "00";
  if (has("fiscalIcmsRate")) data.fiscalIcmsRate = formNum(formData, "fiscalIcmsRate");
  if (has("fiscalPisRate")) data.fiscalPisRate = formNum(formData, "fiscalPisRate");
  if (has("fiscalCofinsRate")) data.fiscalCofinsRate = formNum(formData, "fiscalCofinsRate");
  if (has("fiscalIpiCst")) data.fiscalIpiCst = formStr(formData, "fiscalIpiCst");
  if (has("fiscalIpiRate")) data.fiscalIpiRate = formNum(formData, "fiscalIpiRate");
  if (has("fiscalCreditRate")) data.fiscalCreditRate = formNum(formData, "fiscalCreditRate");
  if (has("fiscalBaseReduction"))
    data.fiscalBaseReduction = formNum(formData, "fiscalBaseReduction");
  await prisma.settings.update({ where: { id: "main" }, data });
  const token = formStr(formData, "contoraToken");
  const a1Path = formStr(formData, "a1Path");
  const a1Password = formStr(formData, "a1Password");
  writeFiscalSecrets({
    ...(token ? { contoraToken: token } : {}),
    ...(a1Path ? { a1Path } : {}),
    ...(a1Password ? { a1Password } : {}),
  });
  revalidatePath("/area-fiscal");
  revalidatePath("/configuracoes");
  redirect(`/area-fiscal?aba=${section}&fiscal=salvo`);
}

// Preset do ramo assistência técnica + acessórios (Área Fiscal →
// Padrões): assistente curto com códigos pré-selecionados do Simples.
// Fora do Simples não chuta CST/alíquota — pede o contador. Produção
// continua dependendo de homologação real + contador.
export async function applyFiscalPreset(formData: FormData) {
  await requireFinance();
  if (!hasCompletoPlan()) {
    redirect(
      "/area-fiscal?aba=padroes&fiscalErro=" +
        encodeURIComponent(PLAN_LOCKED_MESSAGE)
    );
  }
  const regime = formStr(formData, "regime") === "normal" ? "normal" : "simples";
  const vendePecas = formStr(formData, "vendePecas") === "on";
  const prestaServico = formStr(formData, "prestaServico") === "on";
  const outroEstado = formStr(formData, "outroEstado") === "on";
  const temST = formStr(formData, "temST") === "on";
  const serviceChoice =
    formStr(formData, "serviceChoice") === "140201" ? "140201" : "140101";
  const data: Record<string, unknown> = {
    fiscalBranchPreset: JSON.stringify({
      ramo: "assistencia-tecnica-acessorios",
      regime,
      vendePecas,
      prestaServico,
      outroEstado,
      temST,
      serviceChoice,
      appliedAt: new Date().toISOString(),
    }),
  };
  if (regime === "simples") {
    data.fiscalCrt = 1;
    if (vendePecas) {
      data.fiscalCfop = "5102";
      data.fiscalCsosn = "102";
      data.fiscalOrigin = 0;
      data.fiscalUnit = "UN";
      data.fiscalPisCst = "49";
      data.fiscalCofinsCst = "49";
      data.fiscalPisRate = 0;
      data.fiscalCofinsRate = 0;
    }
  } else {
    data.fiscalCrt = 3;
  }
  if (prestaServico) data.fiscalServiceCode = serviceChoice;
  await prisma.settings.update({ where: { id: "main" }, data });
  revalidatePath("/area-fiscal");
  const notes = [
    regime === "simples"
      ? "Padrão do ramo aplicado (Simples: CFOP 5102, CSOSN 102, origem nacional, UN, PIS/COFINS 49)."
      : "Regime normal registrado. CST e alíquotas não foram chutados: peça ao contador e preencha em Ajustes do contador.",
    temST
      ? "Produto com ST usa CFOP 5405 / CSOSN 500 no cadastro do produto (modelo do ramo)."
      : "",
    outroEstado
      ? "Venda para outro estado: confirme o CFOP interestadual com o contador."
      : "",
    "Confira tudo com o contador e teste em homologação antes de produção.",
  ]
    .filter(Boolean)
    .join(" ");
  redirect("/area-fiscal?aba=padroes&fiscal=" + encodeURIComponent(notes));
}

export async function testFiscalConnection(formData: FormData) {
  await requireFinance();
  if (!hasCompletoPlan()) {
    redirect("/area-fiscal?aba=integracao&fiscalErro=" + encodeURIComponent(PLAN_LOCKED_MESSAGE));
  }
  const which = formStr(formData, "provider");
  try {
    const message =
      which === "nfse"
        ? await nfseNacionalProvider.testConnection()
        : await contoraProvider.testConnection();
    redirect(`/area-fiscal?aba=integracao&fiscal=${encodeURIComponent(message)}`);
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err;
    const message = err instanceof Error ? err.message : "Falha no teste.";
    redirect(`/area-fiscal?aba=integracao&fiscalErro=${encodeURIComponent(message)}`);
  }
}

async function issue(type: "NFE" | "NFCE" | "NFSE", saleId?: string, workOrderId?: string, formData?: FormData) {
  const user = await currentUser();
  if (!hasCompletoPlan()) {
    redirect("/area-fiscal?aba=notas&erro=" + encodeURIComponent(PLAN_LOCKED_MESSAGE));
  }
  const s = await fiscalSettings();
  if (!s.fiscalEnabled) {
    redirect("/area-fiscal?aba=notas&erro=" + encodeURIComponent("Módulo fiscal desligado. Ligue na Área Fiscal → Integração (comece em homologação)."));
  }
  let total = 0;
  let customerId: string | undefined;
  if (saleId) {
    const sale = await prisma.sale.findUniqueOrThrow({ where: { id: saleId } });
    total = sale.total;
    customerId = sale.customerId || undefined;
  } else if (workOrderId) {
    const os = await prisma.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
    total =
      type === "NFSE"
        ? os.laborTotal || Math.max(0, os.total - os.partsTotal)
        : os.partsTotal;
    customerId = os.customerId;
  }
  // CPF na nota é opcional (igual mercado): vazio emite sem identificação.
  const recipientDocument = onlyDigits(formData ? formStr(formData, "recipientDocument") : "");
  const recipientName = formData ? formStr(formData, "recipientName") : "";
  if (recipientDocument && !validRecipientDocument(recipientDocument)) {
    redirect("/area-fiscal?aba=notas&erro=" + encodeURIComponent("CPF/CNPJ inválido — confira os dígitos ou emita sem CPF."));
  }
  const doc = await createFiscalDocument({
    type,
    saleId,
    workOrderId,
    customerId,
    recipientDocument: recipientDocument || undefined,
    recipientName: recipientName || undefined,
    total,
    createdById: user.id,
  });
  if (doc.status !== "AUTORIZADA" && doc.status !== "CANCELADA") {
    await processFiscalDocument(doc.id);
  }
  revalidatePath("/area-fiscal");
  redirect("/area-fiscal?aba=notas");
}

export async function issueSaleNfce(saleId: string, formData?: FormData) {
  await issue("NFCE", saleId, undefined, formData);
}
export async function issueSaleNfe(saleId: string, formData?: FormData) {
  await issue("NFE", saleId, undefined, formData);
}
export async function issueOsNfse(workOrderId: string, formData?: FormData) {
  await issue("NFSE", undefined, workOrderId, formData);
}
export async function issueOsNfce(workOrderId: string, formData?: FormData) {
  await issue("NFCE", undefined, workOrderId, formData);
}

export async function refreshFiscal(docId: string) {
  await requireFinance();
  await refreshFiscalDocument(docId);
  revalidatePath("/area-fiscal");
}

export async function retryFiscal(docId: string) {
  await requireFinance();
  // Tentar de novo é emitir: também é Completo. Cancelar e consultar
  // nota já emitida continuam liberados para não deixar a loja na mão.
  if (!hasCompletoPlan()) {
    redirect("/area-fiscal?aba=notas&erro=" + encodeURIComponent(PLAN_LOCKED_MESSAGE));
  }
  await processFiscalDocument(docId);
  revalidatePath("/area-fiscal");
}

export async function cancelFiscal(docId: string, formData: FormData) {
  await requireFinance();
  await cancelFiscalDocument(docId, formStr(formData, "reason"));
  revalidatePath("/area-fiscal");
}
