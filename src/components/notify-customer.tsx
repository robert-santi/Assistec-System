"use client";

import { customerStatusMessage, reviewMessage } from "@/lib/notify";
import { waLink } from "@/lib/format";
import { branchProfile, branchStatusLabel } from "@/lib/branch";

export function NotifyCustomer({
  phone,
  firstName,
  number,
  device,
  status,
  highlight = false,
  reviewUrl,
  shopName,
  branch,
}: {
  branch?: string;
  phone?: string | null;
  firstName: string;
  number: string;
  device: string;
  status: string;
  highlight?: boolean;
  reviewUrl?: string | null;
  shopName?: string | null;
}) {
  const text = customerStatusMessage({
    firstName,
    number,
    device,
    status,
    reviewUrl: reviewUrl || undefined,
    shopName,
    branch,
  });
  const href = waLink(phone, text);
  const reviewHref =
    status === "ENTREGUE" && reviewUrl
      ? waLink(phone, reviewMessage({ firstName, number, device, reviewUrl, shopName }))
      : null;
  const profile = branchProfile(branch);
  const label = branchStatusLabel(profile, status);

  if (!href) {
    return <p className="text-sm text-muted">Cadastre o WhatsApp do {profile.customerSingular.toLowerCase()} para avisar o status.</p>;
  }

  return (
    <div
      className={`rounded-xl border p-4 ${highlight ? "border-brass bg-brass/10" : "border-line bg-sidebar/40"}`}
    >
      {highlight && (
        <p className="mb-2 text-sm font-semibold text-ink">
          Status atualizado para “{label}”. Avise o {profile.customerSingular.toLowerCase()}:
        </p>
      )}
      <div className="space-y-2">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-ok px-4 text-sm font-semibold text-white"
        >
          {status === "ENTREGUE" ? "Agradecer no WhatsApp" : "Avisar no WhatsApp"}
        </a>
        {reviewHref && (
          <a
            href={reviewHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-brass px-4 text-sm font-semibold text-white"
          >
            Pedir avaliação no Google
          </a>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        Abre a conversa com a mensagem pronta. Confira e envie.
      </p>
    </div>
  );
}
