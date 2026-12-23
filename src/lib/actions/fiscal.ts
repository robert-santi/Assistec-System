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

export async function saveFiscalConfig(formData: FormData) {
  await requireFinance();
  const env = formStr(formData, "fiscalEnv") === "producao" ? "producao" : "homologacao";
  if (env === "producao" && formStr(formData, "confirmProduction") !== "PRODUCAO") {
    throw new Error(
      "Para ligar produção, confirme digitando PRODUCAO. Notas de produção são reais."
    );
  }
  const int = (key: string, fallback: number) => {
    const n = Math.trunc(formNum(formData, key));
    return n > 0 ? n : fallback;
  };
  await prisma.settings.update({
    where: { id: "main" },
    data: {
      fiscalEnabled: formStr(formData, "fiscalEnabled") === "on",
      fiscalEnv: env,
      fiscalCrt: int("fiscalCrt", 1),
      fiscalCityCode: formStr(formData, "fiscalCityCode").replace(/\D/g, ""),
      fiscalNfeSeries: int("fiscalNfeSeries", 1),
      fiscalNfceSeries: int("fiscalNfceSeries", 1),
      fiscalDpsSeries: int("fiscalDpsSeries", 1),
      fiscalCsosn: formStr(formData, "fiscalCsosn") || "102",
      fiscalCfop: formStr(formData, "fiscalCfop") || "5102",
      fiscalPisCst: formStr(formData, "fiscalPisCst") || "49",
      fiscalCofinsCst: formStr(formData, "fiscalCofinsCst") || "49",
      fiscalServiceCode: formStr(formData, "fiscalServiceCode").replace(/\D/g, ""),
      fiscalNbs: formStr(formData, "fiscalNbs").replace(/\D/g, ""),
      fiscalIssRate: formNum(formData, "fiscalIssRate"),
      fiscalOrigin: Math.min(8, Math.max(0, Math.trunc(formNum(formData, "fiscalOrigin")))),
      fiscalUnit: (formStr(formData, "fiscalUnit") || "UN").toUpperCase().slice(0, 6),
      fiscalTaxUnit: formStr(formData, "fiscalTaxUnit").toUpperCase().slice(0, 6),
      fiscalIcmsCst: formStr(formData, "fiscalIcmsCst") || "00",
      fiscalIcmsRate: formNum(formData, "fiscalIcmsRate"),
      fiscalPisRate: formNum(formData, "fiscalPisRate"),
      fiscalCofinsRate: formNum(formData, "fiscalCofinsRate"),
      fiscalIpiCst: formStr(formData, "fiscalIpiCst"),
      fiscalIpiRate: formNum(formData, "fiscalIpiRate"),
      fiscalCreditRate: formNum(formData, "fiscalCreditRate"),
      fiscalBaseReduction: formNum(formData, "fiscalBaseReduction"),
    },
  });
  const token = formStr(formData, "contoraToken");
  const a1Path = formStr(formData, "a1Path");
  const a1Password = formStr(formData, "a1Password");
  writeFiscalSecrets({
    ...(token ? { contoraToken: token } : {}),
    ...(a1Path ? { a1Path } : {}),
    ...(a1Password ? { a1Password } : {}),
  });
  revalidatePath("/configuracoes");
  redirect("/configuracoes?fiscal=salvo");
}

export async function testFiscalConnection(formData: FormData) {
  await requireFinance();
  const which = formStr(formData, "provider");
  try {
    const message =
      which === "nfse"
        ? await nfseNacionalProvider.testConnection()
        : await contoraProvider.testConnection();
    redirect(`/configuracoes?fiscal=${encodeURIComponent(message)}`);
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) throw err;
    const message = err instanceof Error ? err.message : "Falha no teste.";
    redirect(`/configuracoes?fiscalErro=${encodeURIComponent(message)}`);
  }
}

async function issue(type: "NFE" | "NFCE" | "NFSE", saleId?: string, workOrderId?: string, formData?: FormData) {
  const user = await currentUser();
  const s = await fiscalSettings();
  if (!s.fiscalEnabled) {
    redirect("/notas-fiscais?erro=" + encodeURIComponent("Módulo fiscal desligado. Ligue em Configurações → Fiscal."));
  }
  let total = 0;
  let customerId: string | undefined;
  if (saleId) {
    const sale = await prisma.sale.findUniqueOrThrow({ where: { id: saleId } });
    total = sale.total;
    customerId = sale.customerId || undefined;
  } else if (workOrderId) {
    const os = await prisma.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
    total = type === "NFSE" ? os.laborTotal || os.total : os.partsTotal;
    customerId = os.customerId;
  }
  // CPF na nota é opcional (igual mercado): vazio emite sem identificação.
  const recipientDocument = onlyDigits(formData ? formStr(formData, "recipientDocument") : "");
  const recipientName = formData ? formStr(formData, "recipientName") : "";
  if (recipientDocument && !validRecipientDocument(recipientDocument)) {
    redirect("/notas-fiscais?erro=" + encodeURIComponent("CPF/CNPJ inválido — confira os dígitos ou emita sem CPF."));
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
  revalidatePath("/notas-fiscais");
  redirect("/notas-fiscais");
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
  revalidatePath("/notas-fiscais");
}

export async function retryFiscal(docId: string) {
  await requireFinance();
  await processFiscalDocument(docId);
  revalidatePath("/notas-fiscais");
}

export async function cancelFiscal(docId: string, formData: FormData) {
  await requireFinance();
  await cancelFiscalDocument(docId, formStr(formData, "reason"));
  revalidatePath("/notas-fiscais");
}
