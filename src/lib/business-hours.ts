// Horário de funcionamento da loja (pedido do Robert, 2026-12-20).
// Guardado em Settings.businessHours como JSON: um item por dia da semana
// (0=domingo … 6=sábado) com abertura, fechamento, fechado o dia todo e
// intervalo opcional (almoço). Vazio = horário não configurado (o selo
// "Oficina aberta" continua como antes e a página do cliente não afirma
// nada). Na Fase B da nuvem este horário sincroniza como informação
// pública da página Acompanhar OS (ver documento da nuvem).

export type DayHours = {
  closed: boolean;
  open: string; // "09:00"
  close: string; // "18:30"
  lunchStart?: string; // "12:00" (opcional)
  lunchEnd?: string; // "13:00"
};

export type BusinessHours = DayHours[]; // índice = getDay()

export const WEEKDAY_LABELS = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function defaultBusinessHours(): BusinessHours {
  return WEEKDAY_LABELS.map((_, day) => ({
    closed: day === 0,
    open: "09:00",
    close: day === 6 ? "14:00" : "18:00",
    lunchStart: "",
    lunchEnd: "",
  }));
}

export function parseBusinessHours(raw: string | null | undefined): BusinessHours | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 7) return null;
    const days: BusinessHours = [];
    for (const item of parsed) {
      const d = item as Partial<DayHours>;
      if (!TIME_RE.test(d.open || "") || !TIME_RE.test(d.close || "")) return null;
      days.push({
        closed: Boolean(d.closed),
        open: d.open as string,
        close: d.close as string,
        lunchStart: TIME_RE.test(d.lunchStart || "") ? d.lunchStart : "",
        lunchEnd: TIME_RE.test(d.lunchEnd || "") ? d.lunchEnd : "",
      });
    }
    return days;
  } catch {
    return null;
  }
}

function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export type OpenStatus =
  | { configured: false }
  | {
      configured: true;
      open: boolean;
      /** "Fecha às 18:30" / "Abre amanhã às 09:00" / "Volta às 13:00" */
      detail: string;
      nextOpening: Date | null;
    };

export function shopOpenStatus(
  hours: BusinessHours | null,
  now = new Date()
): OpenStatus {
  if (!hours) return { configured: false };
  const today = hours[now.getDay()];
  const minutes = now.getHours() * 60 + now.getMinutes();

  const nextOpeningFrom = (fromDayOffset: number, time: string): Date => {
    const d = new Date(now);
    d.setDate(d.getDate() + fromDayOffset);
    const [h, m] = time.split(":").map(Number);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const describeNext = (offset: number, time: string) => {
    if (offset === 0) return `Abre hoje às ${time}`;
    if (offset === 1) return `Abre amanhã às ${time}`;
    const day = WEEKDAY_LABELS[(now.getDay() + offset) % 7].toLowerCase();
    return `Abre ${day} às ${time}`;
  };
  const findNext = (): { offset: number; time: string } | null => {
    for (let offset = 0; offset <= 7; offset++) {
      const day = hours[(now.getDay() + offset) % 7];
      if (day.closed) continue;
      if (offset === 0 && minutes >= toMinutes(day.open)) continue;
      return { offset, time: day.open };
    }
    return null;
  };

  if (!today.closed) {
    const openM = toMinutes(today.open);
    const closeM = toMinutes(today.close);
    const lunchStart = today.lunchStart ? toMinutes(today.lunchStart) : null;
    const lunchEnd = today.lunchEnd ? toMinutes(today.lunchEnd) : null;
    const inLunch =
      lunchStart !== null && lunchEnd !== null && minutes >= lunchStart && minutes < lunchEnd;
    if (minutes >= openM && minutes < closeM && !inLunch) {
      return {
        configured: true,
        open: true,
        detail:
          lunchStart !== null && minutes < lunchStart
            ? `Fecha para almoço às ${today.lunchStart}`
            : `Fecha às ${today.close}`,
        nextOpening: null,
      };
    }
    if (inLunch && today.lunchEnd) {
      return {
        configured: true,
        open: false,
        detail: `Fechada para almoço · volta às ${today.lunchEnd}`,
        nextOpening: nextOpeningFrom(0, today.lunchEnd),
      };
    }
  }

  const next = findNext();
  return {
    configured: true,
    open: false,
    detail: next ? describeNext(next.offset, next.time) : "Horário não definido",
    nextOpening: next ? nextOpeningFrom(next.offset, next.time) : null,
  };
}
