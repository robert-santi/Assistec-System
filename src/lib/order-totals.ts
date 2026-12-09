import { prisma } from "@/lib/prisma";
import { calcOrderTotals } from "@/lib/actions/helpers";

export async function recalcOrder(id: string) {
  const os = await prisma.workOrder.findUnique({
    where: { id },
    include: { items: true, payments: true },
  });
  if (!os) return;
  const totals = calcOrderTotals(os.items, os.discount);
  const paid = os.payments
    .filter((p) => p.status === "PAGO")
    .reduce((s, p) => s + p.amount, 0);
  const paymentStatus =
    paid <= 0 ? "PENDENTE" : paid + 0.009 >= totals.total ? "PAGO" : "PARCIAL";
  await prisma.workOrder.update({
    where: { id },
    data: { ...totals, paymentStatus },
  });
}
