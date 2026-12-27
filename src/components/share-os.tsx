"use client";

// Acompanhar OS (Fase B): link público do cliente
// acompanhar.assistecsystem.com.br/os/<token>. O programa espelha o
// resumo mínimo da OS na nuvem sozinho (src/lib/tracking-sync.ts); aqui
// a loja só copia o link ou envia no WhatsApp com 1 clique (abre a
// conversa com a mensagem pronta — nenhuma automação não-oficial).

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "./ui";
import { waLink } from "@/lib/format";
import { resendTrackingEmailAction } from "@/lib/actions/orders";

export function ShareOsLink({
  url,
  number,
  customerFirstName,
  device,
  phone,
  shopName,
  hasLicense,
  planLocked = false,
  osId,
  trackingEmailStatus,
  trackingEmailError,
  customerEmail,
}: {
  /** Link público já montado no servidor (trackingUrl). */
  url: string;
  number: string;
  customerFirstName: string;
  device: string;
  phone?: string | null;
  shopName: string;
  hasLicense: boolean;
  /** Plano Essencial: acompanhar OS é recurso do Completo. */
  planLocked?: boolean;
  osId?: string;
  trackingEmailStatus?: string | null;
  trackingEmailError?: string | null;
  customerEmail?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resending, startResend] = useTransition();

  if (planLocked) {
    return (
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Acompanhar OS
        </p>
        <p className="text-sm text-muted">
          O link para o cliente acompanhar o reparo pelo celular — enviado
          automaticamente por email quando a OS entra na bancada — faz parte
          do plano <strong className="text-ink">Completo (R$ 79,90/mês)</strong>.
          No Essencial, o programa local continua completo.
        </p>
        <a
          href="https://wa.me/5551993508168?text=Ol%C3%A1!%20Uso%20o%20Assistec%20System%20no%20plano%20Essencial%20e%20quero%20passar%20para%20o%20Completo%20(R%24%2079%2C90%2Fm%C3%AAs)."
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center rounded-xl bg-ok px-3 text-sm font-medium text-white"
        >
          Quero o Completo — WhatsApp (51) 99350-8168
        </a>
      </div>
    );
  }

  if (!hasLicense) {
    return (
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Acompanhar OS
        </p>
        <p className="text-sm text-muted">
          O link de acompanhamento do cliente funciona com a licença ativa,
          porque é ela que identifica a sua loja na nuvem. Ative a chave em{" "}
          <Link href="/configuracoes" className="font-medium text-brass hover:underline">
            Configurações → Licença
          </Link>{" "}
          e o botão aparece aqui automaticamente.
        </p>
      </div>
    );
  }

  const text = `Olá ${customerFirstName}, aqui é da ${shopName}. Acompanhe a ${number} (${device}) neste link: ${url}`;
  const wa = waLink(phone, text);

  return (
    <div className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Acompanhar OS
      </p>
      <p className="break-all rounded-xl border border-line bg-sidebar px-3 py-2 text-xs">
        {url}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? "Copiado" : "Copiar link"}
        </Button>
        {wa && (
          <a
            href={wa}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center rounded-xl bg-ok px-3 text-sm font-medium text-white"
          >
            Enviar no WhatsApp
          </a>
        )}
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center rounded-xl px-3 text-sm font-medium text-ink hover:bg-[var(--hover)]"
        >
          Ver como o cliente
        </a>
      </div>
      {osId && (
        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-xs text-muted">
            {trackingEmailStatus === "ENVIADO"
              ? `Link já enviado por email${customerEmail ? ` para ${customerEmail}` : ""}.`
              : trackingEmailStatus === "FALHOU"
                ? `O email do link falhou${trackingEmailError ? `: ${trackingEmailError}` : "."}`
                : trackingEmailStatus === "SEM_EMAIL"
                  ? "Cliente sem email cadastrado: o link não foi enviado por email."
                  : "O link é enviado por email automaticamente quando a OS entra na bancada."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={resending}
            onClick={() =>
              startResend(async () => {
                const r = await resendTrackingEmailAction(osId);
                setResendMsg(r.message);
              })
            }
          >
            {resending ? "Enviando..." : "Reenviar link por email"}
          </Button>
          {resendMsg && <p className="text-xs text-muted">{resendMsg}</p>}
        </div>
      )}
      <p className="text-xs text-muted">
        Só quem tem este link vê o andamento. Preço, defeito, senha e notas
        internas não aparecem — só status, aparelho e previsão.
      </p>
    </div>
  );
}
