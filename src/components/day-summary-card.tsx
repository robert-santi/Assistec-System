import Link from "next/link";
import { canSeeFinance } from "@/lib/permissions";
import { periodWithComparison } from "@/lib/reports-data";
import { money } from "@/lib/format";
import { HideValuesToggle } from "@/components/day-summary";

// Início do dia (só ADMIN/FINANCEIRO — a consulta nem roda para os
// outros papéis): faturamento recebido hoje, lucro bruto, ticket
// médio e comparação com ontem no mesmo horário. Botão de ocultar
// valores persistido por usuário.
export async function DaySummaryCard({
  role,
  hideValues,
}: {
  role: string;
  hideValues: boolean;
}) {
  if (!canSeeFinance(role)) return null;
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const { current, change } = await periodWithComparison(start, now);
  const mask = (v: number) => (hideValues ? "R$ ••••" : money(v));
  const pct = (v: number | null) =>
    hideValues || v === null ? "" : ` (${v >= 0 ? "+" : ""}${v.toFixed(0)}% vs ontem)`;
  const cards = [
    {
      label: "Faturamento de hoje",
      value: mask(current.revenue),
      hint: `${current.transactions} recebimento(s)${pct(change.revenue)}`,
    },
    {
      label: "Lucro bruto de hoje",
      value: mask(current.grossProfit),
      hint:
        current.margin === null || hideValues
          ? "OS concluídas + vendas pagas, menos custo"
          : `margem ${current.margin.toFixed(0)}%${pct(change.grossProfit)}`,
    },
    {
      label: "Ticket médio",
      value: mask(current.ticket),
      hint: `por recebimento${pct(change.ticket)}`,
    },
  ];
  return (
    <section className="mx-auto mb-6 w-full max-w-3xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">
          Início do dia · só financeiro
        </p>
        <span className="flex items-center gap-2">
          <Link href="/relatorios" className="text-xs font-semibold text-brass hover:underline">
            Relatórios
          </Link>
          <HideValuesToggle initial={hideValues} />
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-3xl border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] p-4 shadow-[var(--card-shadow)]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              {c.label}
            </p>
            <p className="display tnum mt-1 text-2xl text-ink">{c.value}</p>
            <p className="mt-0.5 text-xs text-muted">{c.hint}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
