"use client";

import { followUpMessage } from "@/lib/notify";
import { waLink } from "@/lib/format";

export function FollowUpWa({
  phone,
  firstName,
  number,
  device,
  totalLabel,
  days,
}: {
  phone?: string | null;
  firstName: string;
  number: string;
  device: string;
  totalLabel: string;
  days: number;
}) {
  const href = waLink(
    phone,
    followUpMessage({ firstName, number, device, totalLabel, days })
  );
  if (!href) return <span className="text-xs text-muted">Sem WhatsApp</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-9 items-center rounded-xl bg-ok px-3 text-xs font-semibold text-white"
    >
      Cobrar no WhatsApp
    </a>
  );
}
