"use client";

// Acompanhar OS (Fase B): link público do cliente
// acompanhar.assistecsystem.com.br/os/<token>. O programa espelha o
// resumo mínimo da OS na nuvem sozinho (src/lib/tracking-sync.ts); aqui
// a loja só copia o link ou envia no WhatsApp com 1 clique (abre a
// conversa com a mensagem pronta — nenhuma automação não-oficial).

import { useState } from "react";
import Link from "next/link";
import { Button } from "./ui";
import { waLink } from "@/lib/format";

export function ShareOsLink({
  url,
  number,
  customerFirstName,
  device,
  phone,
  shopName,
  hasLicense,
}: {
  /** Link público já montado no servidor (trackingUrl). */
  url: string;
  number: string;
  customerFirstName: string;
  device: string;
  phone?: string | null;
  shopName: string;
  hasLicense: boolean;
}) {
  const [copied, setCopied] = useState(false);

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
      <p className="text-xs text-muted">
        Só quem tem este link vê o andamento. Preço, defeito, senha e notas
        internas não aparecem — só status, aparelho e previsão.
      </p>
    </div>
  );
}
