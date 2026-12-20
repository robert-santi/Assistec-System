"use client";

// Horário de funcionamento: cartão em Configurações + selo "Oficina
// aberta/fechada" do topo, os dois lendo a mesma configuração.
import { useActionState, useEffect, useState } from "react";
import { Button, Input } from "./ui";
import { saveBusinessHoursAction, type ActionState } from "@/lib/actions/system";
import {
  WEEKDAY_LABELS,
  defaultBusinessHours,
  parseBusinessHours,
  shopOpenStatus,
  type BusinessHours,
  type DayHours,
} from "@/lib/business-hours";

export function OpenBadge({ businessHours }: { businessHours: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const status = shopOpenStatus(parseBusinessHours(businessHours), now);
  if (!status.configured) {
    return (
      <span className="flex items-center gap-1.5 rounded-full bg-ok/10 px-2.5 py-1 font-semibold text-ok ring-1 ring-inset ring-ok/25">
        <span className="h-1.5 w-1.5 rounded-full bg-ok shadow-[0_0_8px_rgba(61,220,151,0.7)]" />
        Oficina aberta
      </span>
    );
  }
  return (
    <span
      title={status.detail}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold ring-1 ring-inset ${
        status.open
          ? "bg-ok/10 text-ok ring-ok/25"
          : "bg-danger/10 text-danger ring-danger/25"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status.open ? "bg-ok shadow-[0_0_8px_rgba(61,220,151,0.7)]" : "bg-danger"
        }`}
      />
      {status.open ? "Oficina aberta" : "Oficina fechada"}
      <span className="hidden font-normal opacity-80 xl:inline">· {status.detail}</span>
    </span>
  );
}

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // segunda primeiro

export function BusinessHoursCard({ businessHours }: { businessHours: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveBusinessHoursAction,
    {}
  );
  const [days, setDays] = useState<BusinessHours>(
    () => parseBusinessHours(businessHours) ?? defaultBusinessHours()
  );
  const [configured, setConfigured] = useState(Boolean(parseBusinessHours(businessHours)));

  function patch(day: number, change: Partial<DayHours>) {
    setDays((prev) => prev.map((d, i) => (i === day ? { ...d, ...change } : d)));
    setConfigured(true);
  }

  return (
    <div>
      <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Horário de funcionamento
      </p>
      <p className="mb-4 text-sm leading-relaxed text-muted">
        Alimenta o selo “Oficina aberta/fechada” do topo e o aviso na página do cliente
        (Acompanhar OS), com o próximo horário de abertura quando estiver fechada.
      </p>
      <form action={action} className="space-y-2">
        <input type="hidden" name="businessHours" value={configured ? JSON.stringify(days) : ""} />
        {ORDER.map((day) => {
          const d = days[day];
          return (
            <div
              key={day}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line/60 bg-paper-2/50 px-3 py-2"
            >
              <span className="w-32 text-sm font-medium text-ink">{WEEKDAY_LABELS[day]}</span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={d.closed}
                  onChange={(e) => patch(day, { closed: e.target.checked })}
                  className="h-4 w-4 accent-[var(--brass)]"
                />
                Fechado
              </label>
              {!d.closed && (
                <>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    Abre
                    <Input
                      type="time"
                      value={d.open}
                      onChange={(e) => patch(day, { open: e.target.value })}
                      className="h-9 w-28"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    Fecha
                    <Input
                      type="time"
                      value={d.close}
                      onChange={(e) => patch(day, { close: e.target.value })}
                      className="h-9 w-28"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    Almoço
                    <Input
                      type="time"
                      value={d.lunchStart || ""}
                      onChange={(e) => patch(day, { lunchStart: e.target.value })}
                      className="h-9 w-28"
                      aria-label={`Início do almoço de ${WEEKDAY_LABELS[day]}`}
                    />
                    às
                    <Input
                      type="time"
                      value={d.lunchEnd || ""}
                      onChange={(e) => patch(day, { lunchEnd: e.target.value })}
                      className="h-9 w-28"
                      aria-label={`Fim do almoço de ${WEEKDAY_LABELS[day]}`}
                    />
                  </label>
                </>
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted">
          Intervalo de almoço é opcional — deixe em branco se a loja não fecha no almoço.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando..." : "Salvar horário"}
          </Button>
          {configured && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfigured(false)}
            >
              Apagar horário
            </Button>
          )}
        </div>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
        {state.message && <p className="text-sm text-ok">{state.message}</p>}
      </form>
    </div>
  );
}
