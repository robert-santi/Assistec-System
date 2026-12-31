import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { OS_STATUS, type OsStatus } from "@/lib/constants";
import { notifyReadyByEmail, notifyTrackingByEmail } from "@/lib/email";
import { queueTrackingSync } from "@/lib/tracking-sync";
import { queueOwnerSync } from "@/lib/owner-sync";

// Núcleo da mudança de status da OS — TODOS os efeitos colaterais moram
// aqui (email automático ao ficar PRONTA, limpeza dos avisos ao voltar
// para a bancada, baixa/estorno da peça interna, histórico, espelhos na
// nuvem). A tela da OS, o Kanban e a fila de comandos do App Assistec
// System (celular) chamam este mesmo caminho, então o comportamento é
// idêntico nos três.
//
// Fica fora de src/lib/actions/orders.ts de propósito: aquele arquivo é
// "use server" e tudo que ele exporta vira ação chamável pelo navegador
// — exportar daqui com ator opcional abriria uma porta sem sessão. As
// actions conferem o usuário logado e passam o ator; a fila do app
// passa o ator quando há sessão no PC, ou null no periódico sem
// ninguém logado (aí a baixa de peça usa o primeiro ADMIN ativo).

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// Peça interna da OS: baixa ao concluir/entregar, estorno ao cancelar
// ou reabrir. Idempotente pelo flag stockDeducted — repetir o status
// não baixa nem estorna duas vezes. Roda na mesma transação do status.
async function syncInternalParts(
  tx: Tx,
  workOrderId: string,
  userId: string,
  action: "baixa" | "estorno"
) {
  const items = await tx.workOrderItem.findMany({
    where: {
      workOrderId,
      type: "PECA_INTERNA",
      stockDeducted: action === "estorno",
    },
  });
  for (const item of items) {
    if (!item.productId) continue;
    await tx.product.update({
      where: { id: item.productId },
      data: {
        stock:
          action === "baixa"
            ? { decrement: item.qty }
            : { increment: item.qty },
      },
    });
    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        type: action === "baixa" ? "SAIDA" : "ENTRADA",
        qty: item.qty,
        reason:
          action === "baixa"
            ? `Baixa de peça interna da OS${item.isWarranty ? " (garantia)" : ""}`
            : "Estorno de peça interna da OS",
        workOrderId,
        userId,
      },
    });
    await tx.workOrderItem.update({
      where: { id: item.id },
      data: { stockDeducted: action === "baixa" },
    });
  }
  return items.length;
}

const WORKING_STATUSES = [
  "ABERTA",
  "TRIAGEM",
  "DIAGNOSTICO",
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_PECA",
  "EM_REPARO",
  "CONTROLE_QUALIDADE",
];

function safeRevalidate(path: string) {
  // No periódico da fila do app não há requisição em andamento e o
  // revalidatePath pode lançar — a tela se atualiza na próxima
  // navegação; nunca deixar isso desfazer a mudança de status.
  try {
    revalidatePath(path);
  } catch {
    /* sem contexto de requisição: segue o jogo */
  }
}

export async function applyWorkOrderStatus(
  id: string,
  status: OsStatus,
  actor?: { id: string } | null,
  opts?: { message?: string }
): Promise<{ previousStatus: string | null }> {
  if (!(status in OS_STATUS)) throw new Error("Status inválido.");
  const previous = await prisma.workOrder.findUnique({
    where: { id },
    select: { status: true, number: true },
  });
  if (!previous) throw new Error("OS não encontrada.");

  // A baixa/estorno de peça interna precisa de autor na movimentação.
  // Sem ator (fila do app no periódico), usa o primeiro ADMIN ativo;
  // se a OS tem peça para movimentar e não há admin, recusa ANTES de
  // mudar qualquer coisa, com motivo claro para voltar ao app.
  const stockAction: "baixa" | "estorno" | null =
    status === "PRONTA" || status === "ENTREGUE"
      ? "baixa"
      : status === "CANCELADA" ||
          (WORKING_STATUSES.includes(status) &&
            (previous.status === "PRONTA" || previous.status === "ENTREGUE"))
        ? "estorno"
        : null;
  let stockActorId = actor?.id || null;
  if (stockAction && !stockActorId) {
    const pendingParts = await prisma.workOrderItem.count({
      where: {
        workOrderId: id,
        type: "PECA_INTERNA",
        stockDeducted: stockAction === "estorno",
        productId: { not: null },
      },
    });
    if (pendingParts > 0) {
      const admin = await prisma.user.findFirst({
        where: { role: "ADMIN", active: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (!admin) {
        throw new Error(
          `A ${previous.number} tem peça interna para ${stockAction === "baixa" ? "baixar" : "estornar"} e não há administrador ativo no programa para registrar a movimentação. Faça esta mudança no PC da loja.`
        );
      }
      stockActorId = admin.id;
    }
  }

  const now = new Date();
  const data: {
    status: string;
    startedAt?: Date;
    finishedAt?: Date;
    deliveredAt?: Date | null;
    approvedAt?: Date;
    notifiedAt?: Date | null;
    emailNotifiedAt?: Date | null;
    emailNotifyStatus?: string | null;
    emailNotifyError?: string | null;
  } = { status };
  if (status === "EM_REPARO") data.startedAt = now;
  if (status === "PRONTA" || status === "ENTREGUE") data.finishedAt = now;
  if (status === "ENTREGUE") data.deliveredAt = now;
  // Reabriu (voltou para a bancada/pronta/cancelou): a data de entrega
  // antiga sai, senão garantia, follow-up, expiração do link (90 dias)
  // e relatórios contam uma entrega que não vale mais. GARANTIA mantém:
  // o aparelho foi entregue e voltou pelo mesmo serviço.
  else if (status !== "GARANTIA") data.deliveredAt = null;
  if (status === "AGUARDANDO_PECA" || status === "EM_REPARO") data.approvedAt = now;
  // Voltou para a bancada: quando ficar pronta de novo, entra na fila de
  // avisos outra vez (WhatsApp e email). Entregue mantém os registros.
  if (status !== "PRONTA" && status !== "ENTREGUE") {
    data.notifiedAt = null;
    data.emailNotifiedAt = null;
    data.emailNotifyStatus = null;
    data.emailNotifyError = null;
  }

  await prisma.$transaction(async (tx) => {
    await tx.workOrder.update({ where: { id }, data });
    // Peça interna acompanha o status: concluiu/entregou baixa;
    // cancelou ou reabriu (voltou para a bancada) estorna. Garantia não
    // estorna a peça original — a peça da garantia baixa à parte.
    if (stockAction && stockActorId) {
      await syncInternalParts(tx, id, stockActorId, stockAction);
    }
  });
  safeRevalidate("/estoque");

  // Ficou pronta agora: avisa o cliente por email automaticamente.
  // notifyReadyByEmail nunca lança erro — email fora do ar não trava
  // nem desfaz a mudança de status; o resultado fica gravado na OS.
  if (status === "PRONTA" && previous.status !== "PRONTA") {
    await notifyReadyByEmail(id);
  }
  // Entrou na bancada e o email do link ainda não saiu (ex.: falhou na
  // criação ou o cliente ganhou email depois): tenta agora, uma vez só —
  // o registro na OS impede repetir a cada mudança de status.
  if (status === "TRIAGEM" || status === "EM_REPARO") {
    void notifyTrackingByEmail(id).catch(() => {});
  }
  await prisma.workOrderEvent.create({
    data: {
      workOrderId: id,
      userId: actor?.id || null,
      type: "STATUS",
      message:
        opts?.message || `Status alterado para ${OS_STATUS[status].label}.`,
    },
  });
  // Acompanhar OS: o cliente vê o status novo no link (segundo plano,
  // sem travar a mudança de status nem o Kanban).
  queueTrackingSync(id);
  queueOwnerSync();
  safeRevalidate("/os");
  safeRevalidate(`/os/${id}`);
  safeRevalidate("/painel");
  return { previousStatus: previous.status };
}
