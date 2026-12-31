import { prisma } from "@/lib/prisma";
import { assertDiscountWithinSubtotal, nextNumber } from "@/lib/actions/helpers";
import { validateSalePayments, type SalePaymentInput } from "@/lib/metrics";

// Núcleo da venda do PDV — venda, itens, baixa de estoque e
// movimentações numa transação só. O caixa do balcão
// (src/lib/actions/cash.ts) e a venda pelo App Assistec System
// (fila de comandos, Fase C) chamam este mesmo caminho.
//
// Diferença de preço: no balcão o preço é sempre o do cadastro
// (honorItemPrice=false, o que o navegador manda é ignorado). No app,
// o preço é o que o dono viu/negociou no celular e os pagamentos já
// somam esse total — honrar o preço do comando evita recusar venda
// fechada por reajuste de cadastro; o custo continua sendo o do banco.
// Item sem productId (avulso) só existe no app: não baixa estoque.
//
// Fica fora de actions/cash.ts ("use server") pelo mesmo motivo do
// order-status.ts: exportar daqui não vira ação chamável sem sessão.

export type SaleCoreItem = {
  productId?: string | null;
  description?: string;
  qty: number;
  unitPrice?: number;
};

export type SaleCoreInput = {
  actorId: string;
  registerId: string;
  customerId?: string | null;
  items: SaleCoreItem[];
  discount: number;
  // null = venda em aberto (sem pagamento agora, só balcão).
  payments: SalePaymentInput[] | null;
  // Forma única do balcão antigo: paga o total real calculado aqui.
  singlePaymentMethod?: string;
  honorItemPrice: boolean;
  notes?: string | null;
};

export async function createSaleCore(
  input: SaleCoreInput
): Promise<{ saleId: string; number: string; total: number }> {
  if (!input.items.length) throw new Error("A venda precisa de pelo menos um item.");
  return prisma.$transaction(async (tx) => {
    const productIds = [
      ...new Set(
        input.items.map((i) => i.productId).filter((id): id is string => Boolean(id))
      ),
    ];
    const products = productIds.length
      ? await tx.product.findMany({ where: { id: { in: productIds } } })
      : [];
    const lines = input.items.map((item) => {
      if (!(item.qty > 0) || !Number.isFinite(item.qty)) {
        throw new Error("Quantidade inválida num item da venda.");
      }
      const product = item.productId
        ? products.find((p) => p.id === item.productId)
        : undefined;
      if (item.productId && !product) {
        throw new Error(
          `Produto não encontrado no PC${item.description ? `: ${item.description}` : ""}. Ele pode ter sido excluído — confira o estoque e refaça a venda.`
        );
      }
      if (product && !product.active) {
        throw new Error(`Produto inativo no PC: ${product.name}. Reative no estoque ou tire da venda.`);
      }
      const unitPrice = input.honorItemPrice
        ? Math.round((item.unitPrice ?? product?.salePrice ?? 0) * 100) / 100
        : product!.salePrice;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new Error("Preço inválido num item da venda.");
      }
      return {
        productId: product?.id || null,
        sku: product?.sku || "",
        description: product?.name || (item.description || "").trim() || "Item avulso",
        qty: item.qty,
        unitPrice,
        cost: product?.costPrice || 0,
        imei: product?.imei1 || null,
      };
    });
    // Estoque conferido somando linhas do mesmo produto (duas linhas
    // de 1 com estoque 1 não passam), com motivo claro para o app.
    const wantedByProduct = new Map<string, number>();
    for (const line of lines) {
      if (line.productId) {
        wantedByProduct.set(
          line.productId,
          (wantedByProduct.get(line.productId) || 0) + line.qty
        );
      }
    }
    for (const [productId, wanted] of wantedByProduct) {
      const product = products.find((p) => p.id === productId)!;
      if (product.stock < wanted) {
        throw new Error(
          `Estoque insuficiente: ${product.name} (tem ${product.stock} no PC, a venda pede ${wanted}). Ajuste a venda e tente de novo.`
        );
      }
    }
    const subtotal =
      Math.round(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0) * 100) / 100;
    // Desconto conferido contra o subtotal REAL, dentro da transação.
    const discount = assertDiscountWithinSubtotal(input.discount, subtotal);
    const total = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
    const isOpen = input.payments === null && !input.singlePaymentMethod;
    // Formas somando o total, troco só no dinheiro (validateSalePayments).
    const payments = isOpen
      ? []
      : validateSalePayments(
          input.payments ?? [{ method: input.singlePaymentMethod!, amount: total }],
          total
        );
    const number = await nextNumber("sale", tx);
    const sale = await tx.sale.create({
      data: {
        number,
        registerId: input.registerId,
        userId: input.actorId,
        customerId: input.customerId || null,
        status: isOpen ? "EM_ABERTO" : "PAGA",
        subtotal,
        discount,
        total,
        paymentMethod: isOpen
          ? "EM_ABERTO"
          : payments.length > 1
            ? "MULTIPLO"
            : payments[0].method,
        notes: input.notes || null,
      },
    });
    for (const pay of payments) {
      await tx.salePayment.create({
        data: {
          saleId: sale.id,
          userId: input.actorId,
          method: pay.method,
          amount: pay.amount,
          receivedAmount: pay.receivedAmount,
          changeAmount: pay.changeAmount,
        },
      });
    }
    for (const line of lines) {
      await tx.saleItem.create({
        data: {
          saleId: sale.id,
          productId: line.productId,
          sku: line.sku,
          description: line.description,
          qty: line.qty,
          unitPrice: line.unitPrice,
          cost: line.cost,
          imei: line.imei,
        },
      });
      if (!line.productId) continue;
      // Baixa condicional: se outro balcão levou a última peça entre a
      // conferência e agora, a transação inteira volta atrás.
      const lowered = await tx.product.updateMany({
        where: { id: line.productId, stock: { gte: line.qty } },
        data: { stock: { decrement: line.qty } },
      });
      if (lowered.count !== 1) {
        throw new Error(
          `Estoque insuficiente: ${line.description}. Ajuste a venda e tente de novo.`
        );
      }
      await tx.stockMovement.create({
        data: {
          productId: line.productId,
          type: "SAIDA",
          qty: line.qty,
          reason: `Venda ${number}`,
          userId: input.actorId,
        },
      });
    }
    return { saleId: sale.id, number, total };
  });
}
