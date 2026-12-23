"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { OS_STATUS, PHOTO_KINDS, PRIORITY, ORIGIN, DEVICE_TYPES, type OsStatus } from "@/lib/constants";
import { detectImageMime } from "@/lib/image-mime";
import { enumOf, moneyNonNegative, parseOrThrow, qtyPositive } from "@/lib/validation";
import { z } from "zod";
import { currentUser, formNum, formOpt, formStr, nextNumber, newPublicToken } from "./helpers";
import { recalcOrder } from "@/lib/order-totals";
import { notifyReadyByEmail } from "@/lib/email";
import { queueTrackingSync } from "@/lib/tracking-sync";
import { queueOwnerSync } from "@/lib/owner-sync";

const warrantyDaysSchema = z
  .number({ error: "Garantia inválida." })
  .finite("Garantia inválida.")
  .nonnegative("Garantia não pode ser negativa.")
  .max(3650, "Garantia muito alta. Confira os dias.");

function optionalDate(raw: string, label: string): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new Error(`${label} inválida.`);
  return d;
}

type ItemInput = {
  type: string;
  description: string;
  productId?: string | null;
  qty: number;
  unitPrice: number;
  cost?: number;
};

export async function createWorkOrder(formData: FormData) {
  const user = await currentUser();
  let customerId = formStr(formData, "customerId");
  let deviceId = formStr(formData, "deviceId");
  const reportedIssue = formStr(formData, "reportedIssue");

  if (customerId === "__new__" || !customerId) {
    const name = formStr(formData, "newCustomerName");
    const document = formStr(formData, "newCustomerDocument");
    if (!name || !document) {
      throw new Error("Para novo cliente, informe nome e CPF/CNPJ.");
    }
    const created = await prisma.customer.create({
      data: {
        type: parseOrThrow(
          z.enum(["PF", "PJ"], { error: "Tipo de cliente inválido." }),
          formStr(formData, "newCustomerType") || "PF"
        ),
        name,
        document,
        phone: formOpt(formData, "newCustomerPhone"),
        whatsapp: formOpt(formData, "newCustomerWhatsapp") || formOpt(formData, "newCustomerPhone"),
        email: formOpt(formData, "newCustomerEmail"),
      },
    });
    customerId = created.id;
    deviceId = "__new__";
  }

  if (deviceId === "__new__" || !deviceId) {
    const brand = formStr(formData, "newDeviceBrand");
    const model = formStr(formData, "newDeviceModel");
    if (!brand || !model) {
      throw new Error("Para novo equipamento, informe marca e modelo.");
    }
    const created = await prisma.device.create({
      data: {
        customerId,
        type: parseOrThrow(
          enumOf(DEVICE_TYPES, "Tipo de equipamento inválido."),
          formStr(formData, "newDeviceType") || "CELULAR"
        ),
        brand,
        model,
        color: formOpt(formData, "newDeviceColor"),
        imei: formOpt(formData, "newDeviceImei"),
        serialNumber: formOpt(formData, "newDeviceSerial"),
        unlockCode: formOpt(formData, "newDeviceUnlock"),
      },
    });
    deviceId = created.id;
  }

  if (!customerId || !deviceId || !reportedIssue) {
    throw new Error("Cliente, equipamento e defeito informado são obrigatórios.");
  }
  const number = await nextNumber("os");
  const settings = await prisma.settings.findUnique({ where: { id: "main" } });
  const os = await prisma.workOrder.create({
    data: {
      number,
      publicToken: newPublicToken(),
      customerId,
      deviceId,
      technicianId: formOpt(formData, "technicianId"),
      attendantId: user.id,
      status: "ABERTA",
      priority: parseOrThrow(
        enumOf(PRIORITY, "Prioridade inválida."),
        formStr(formData, "priority") || "NORMAL"
      ),
      origin: parseOrThrow(
        enumOf(ORIGIN, "Origem inválida."),
        formStr(formData, "origin") || "BALCAO"
      ),
      reportedIssue,
      internalNotes: formOpt(formData, "internalNotes"),
      conditionChecklist: formOpt(formData, "conditionChecklist"),
      accessoriesIn: formOpt(formData, "accessoriesIn"),
      warrantyDays: parseOrThrow(
        warrantyDaysSchema,
        formNum(formData, "warrantyDays") || settings?.warrantyDefaultDays || 90
      ),
      estimatedReadyAt: optionalDate(formStr(formData, "estimatedReadyAt"), "Previsão"),
      events: {
        create: {
          userId: user.id,
          type: "CRIADA",
          message: `OS ${number} aberta no balcão.`,
        },
      },
    },
  });
  // Acompanhar OS: espelha o resumo na nuvem em segundo plano (nunca
  // bloqueia a criação; sem licença ou sem internet, só não sobe agora).
  queueTrackingSync(os.id);
  queueOwnerSync();
  revalidatePath("/os");
  revalidatePath("/clientes");
  revalidatePath("/equipamentos");
  redirect(`/os/${os.id}`);
}

export async function updateWorkOrderMeta(formData: FormData) {
  const user = await currentUser();
  const id = formStr(formData, "id");
  await prisma.workOrder.update({
    where: { id },
    data: {
      technicianId: formOpt(formData, "technicianId"),
      priority: parseOrThrow(
        enumOf(PRIORITY, "Prioridade inválida."),
        formStr(formData, "priority") || "NORMAL"
      ),
      origin: parseOrThrow(
        enumOf(ORIGIN, "Origem inválida."),
        formStr(formData, "origin") || "BALCAO"
      ),
      reportedIssue: formStr(formData, "reportedIssue"),
      diagnosis: formOpt(formData, "diagnosis"),
      solution: formOpt(formData, "solution"),
      internalNotes: formOpt(formData, "internalNotes"),
      publicNotes: formOpt(formData, "publicNotes"),
      accessoriesIn: formOpt(formData, "accessoriesIn"),
      warrantyDays: parseOrThrow(
        warrantyDaysSchema,
        formNum(formData, "warrantyDays") || 90
      ),
      discount: parseOrThrow(moneyNonNegative("Desconto"), formNum(formData, "discount")),
      estimatedReadyAt: optionalDate(formStr(formData, "estimatedReadyAt"), "Previsão"),
    },
  });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: id,
      userId: user.id,
      type: "ATUALIZADA",
      message: "Dados da OS atualizados.",
    },
  });
  await recalcOrder(id);
  // Previsão/dados podem ter mudado: atualiza o acompanhamento.
  queueTrackingSync(id);
  queueOwnerSync();
  revalidatePath(`/os/${id}`);
}

// Núcleo da mudança de status — TODOS os efeitos colaterais moram aqui
// (email automático ao ficar PRONTA, limpeza dos avisos ao voltar para a
// bancada, histórico). A tela da OS e o Kanban (arrastar e soltar) chamam
// este mesmo caminho, então o comportamento é idêntico.
async function applyWorkOrderStatus(id: string, status: OsStatus) {
  const user = await currentUser();
  if (!(status in OS_STATUS)) throw new Error("Status inválido.");
  const previous = await prisma.workOrder.findUnique({
    where: { id },
    select: { status: true },
  });
  const now = new Date();
  const data: {
    status: string;
    startedAt?: Date;
    finishedAt?: Date;
    deliveredAt?: Date;
    approvedAt?: Date;
    notifiedAt?: Date | null;
    emailNotifiedAt?: Date | null;
    emailNotifyStatus?: string | null;
    emailNotifyError?: string | null;
  } = { status };
  if (status === "EM_REPARO") data.startedAt = now;
  if (status === "PRONTA" || status === "ENTREGUE") data.finishedAt = now;
  if (status === "ENTREGUE") data.deliveredAt = now;
  if (status === "AGUARDANDO_PECA" || status === "EM_REPARO") data.approvedAt = now;
  // Voltou para a bancada: quando ficar pronta de novo, entra na fila de
  // avisos outra vez (WhatsApp e email). Entregue mantém os registros.
  if (status !== "PRONTA" && status !== "ENTREGUE") {
    data.notifiedAt = null;
    data.emailNotifiedAt = null;
    data.emailNotifyStatus = null;
    data.emailNotifyError = null;
  }

  await prisma.workOrder.update({ where: { id }, data });

  // Ficou pronta agora: avisa o cliente por email automaticamente.
  // notifyReadyByEmail nunca lança erro — email fora do ar não trava
  // nem desfaz a mudança de status; o resultado fica gravado na OS.
  if (status === "PRONTA" && previous?.status !== "PRONTA") {
    await notifyReadyByEmail(id);
  }
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: id,
      userId: user.id,
      type: "STATUS",
      message: `Status alterado para ${OS_STATUS[status].label}.`,
    },
  });
  // Acompanhar OS: o cliente vê o status novo no link (segundo plano,
  // sem travar a mudança de status nem o Kanban).
  queueTrackingSync(id);
  queueOwnerSync();
  revalidatePath("/os");
  revalidatePath(`/os/${id}`);
  revalidatePath("/painel");
}

export async function setWorkOrderStatus(
  id: string,
  status: OsStatus,
  _form?: FormData
) {
  await applyWorkOrderStatus(id, status);
  redirect(`/os/${id}?avisar=1`);
}

// Kanban: arrastar o cartão para outra coluna muda o status sem sair da
// tela. Erro volta em pt-BR para o cartão retornar à coluna original.
export async function moveWorkOrderStatusAction(
  id: string,
  status: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!(status in OS_STATUS)) return { ok: false, error: "Status inválido." };
    await applyWorkOrderStatus(id, status as OsStatus);
    return { ok: true };
  } catch (e) {
    console.error("moveWorkOrderStatusAction", e);
    return {
      ok: false,
      error: "Não foi possível mudar o status da OS. O cartão voltou para a coluna anterior.",
    };
  }
}

export async function addWorkOrderItem(formData: FormData) {
  const user = await currentUser();
  const workOrderId = formStr(formData, "workOrderId");
  const type = parseOrThrow(
    z.enum(["SERVICO", "PECA"], { error: "Tipo de item inválido." }),
    formStr(formData, "type") || "SERVICO"
  );
  const productId = formOpt(formData, "productId");
  let description = formStr(formData, "description");
  let unitPrice = parseOrThrow(
    moneyNonNegative("Preço do item"),
    formNum(formData, "unitPrice")
  );
  let cost = parseOrThrow(moneyNonNegative("Custo do item"), formNum(formData, "cost"));
  const qtyRaw = formNum(formData, "qty");
  const qty = qtyRaw === 0 ? 1 : parseOrThrow(qtyPositive(), qtyRaw);

  if (productId) {
    const p = await prisma.product.findUnique({ where: { id: productId } });
    if (!p) throw new Error("Peça não encontrada.");
    if (p.stock < qty) throw new Error(`Estoque insuficiente de ${p.name}.`);
    description = description || p.name;
    unitPrice = unitPrice || p.salePrice;
    cost = cost || p.costPrice;
    await prisma.product.update({
      where: { id: productId },
      data: { stock: { decrement: qty } },
    });
    await prisma.stockMovement.create({
      data: {
        productId,
        type: "SAIDA",
        qty,
        reason: "Baixa por OS",
        workOrderId,
        userId: user.id,
      },
    });
  }

  if (!description) throw new Error("Descrição obrigatória.");

  await prisma.workOrderItem.create({
    data: { workOrderId, type, description, productId, qty, unitPrice, cost },
  });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId,
      userId: user.id,
      type: "ITEM",
      message: `Item adicionado: ${description}`,
    },
  });
  await recalcOrder(workOrderId);
  revalidatePath(`/os/${workOrderId}`);
  revalidatePath("/estoque");
}

export async function removeWorkOrderItem(itemId: string, _form?: FormData) {
  const user = await currentUser();
  const item = await prisma.workOrderItem.findUnique({ where: { id: itemId } });
  if (!item) return;
  if (item.productId) {
    await prisma.product.update({
      where: { id: item.productId },
      data: { stock: { increment: item.qty } },
    });
    await prisma.stockMovement.create({
      data: {
        productId: item.productId,
        type: "ENTRADA",
        qty: item.qty,
        reason: "Estorno de item da OS",
        workOrderId: item.workOrderId,
        userId: user.id,
      },
    });
  }
  await prisma.workOrderItem.delete({ where: { id: itemId } });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: item.workOrderId,
      userId: user.id,
      type: "ITEM",
      message: `Item removido: ${item.description}`,
    },
  });
  await recalcOrder(item.workOrderId);
  revalidatePath(`/os/${item.workOrderId}`);
}

// Retorna { ok, error } em vez de lançar: em produção o Next mascara a
// mensagem de erro lançado em server action, e a recusa da foto precisa
// chegar clara na tela.
export async function addOsPhoto(
  formData: FormData
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await currentUser();
  const workOrderId = formStr(formData, "workOrderId");
  const kindParsed = enumOf(PHOTO_KINDS, "Tipo de foto inválido.").safeParse(
    formStr(formData, "kind") || "ENTRADA"
  );
  if (!kindParsed.success) return { ok: false, error: "Tipo de foto inválido." };
  const kind = kindParsed.data;
  const file = formData.get("file");
  if (!workOrderId || !(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione uma foto." };
  }
  if (file.size > 3_500_000) {
    return { ok: false, error: "Foto grande demais (máx. 3,5 MB)." };
  }
  const count = await prisma.workOrderPhoto.count({ where: { workOrderId } });
  if (count >= 16) return { ok: false, error: "Limite de 16 fotos nesta OS." };
  const data = Buffer.from(await file.arrayBuffer());
  // Tipo conferido pelos magic bytes, igual à logo — nunca pelo
  // Content-Type que o cliente declara. HTML/SVG disfarçado de foto é
  // recusado aqui e nunca é servido depois (XSS armazenado).
  const mime = detectImageMime(data);
  if (!mime) {
    return {
      ok: false,
      error:
        "Arquivo recusado: isso não é uma foto válida. Envie uma imagem JPG, PNG, WebP ou GIF.",
    };
  }
  await prisma.workOrderPhoto.create({
    data: {
      workOrderId,
      kind,
      mime,
      data,
    },
  });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId,
      userId: user.id,
      type: "FOTO",
      message: "Foto adicionada à OS.",
    },
  });
  revalidatePath(`/os/${workOrderId}`);
  return { ok: true };
}

export async function deleteOsPhoto(id: string, _form?: FormData) {
  const user = await currentUser();
  const photo = await prisma.workOrderPhoto.findUnique({ where: { id } });
  if (!photo) return;
  await prisma.workOrderPhoto.delete({ where: { id } });
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: photo.workOrderId,
      userId: user.id,
      type: "FOTO",
      message: "Foto excluída da OS.",
    },
  });
  revalidatePath(`/os/${photo.workOrderId}`);
}

export async function approveQuoteOnOrder(id: string) {
  await setWorkOrderStatus(id, "EM_REPARO");
}
