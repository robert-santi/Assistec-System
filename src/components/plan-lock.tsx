// Cartão de recurso do plano Completo mostrado no Essencial: vitrine
// dentro do programa, sem atrapalhar o uso local. Preços aprovados pelo
// Robert em 27/12/2026 (Essencial R$ 49,90 / Completo R$ 79,90).
// Constantes espelhadas de src/lib/license.ts (módulo de servidor, não
// pode entrar em componente): manter os dois lados iguais.
const SALES_WHATSAPP = "5551993508168";
const SALES_WHATSAPP_LABEL = "(51) 99350-8168";

export function PlanLockedCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const text = encodeURIComponent(
    `Olá! Uso o Assistec System no plano Essencial e quero passar para o Completo (R$ 79,90/mês) para liberar: ${title}.`
  );
  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        {title}
      </p>
      <p className="mb-3 text-sm leading-relaxed text-muted">{description}</p>
      <p className="mb-3 rounded-xl border border-brass/40 bg-brass/10 px-3 py-2 text-sm text-ink">
        Disponível no plano <strong>Completo — R$ 79,90/mês</strong>. No
        Essencial (R$ 49,90/mês) o programa local continua completo: OS,
        caixa, estoque e etiquetas sem limite.
      </p>
      <a
        href={`https://wa.me/${SALES_WHATSAPP}?text=${text}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-9 items-center rounded-xl bg-ok px-3 text-sm font-medium text-white"
      >
        Quero o Completo — WhatsApp {SALES_WHATSAPP_LABEL}
      </a>
    </div>
  );
}
