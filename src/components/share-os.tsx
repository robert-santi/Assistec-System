"use client";

// ESTACIONADO (2026-12-18): o link de acompanhamento aponta para o PC local
// (127.0.0.1) e não abre fora da loja, então este bloco saiu da interface.
// Volta quando existir a versão em nuvem com link público. Não usar até lá.

import { useEffect, useState } from "react";
import { Button } from "./ui";

export function ShareOsLink({
  token,
  number,
  customerFirstName,
  device,
  phone,
}: {
  token: string;
  number: string;
  customerFirstName: string;
  device: string;
  phone?: string | null;
}) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setUrl(`${window.location.origin}/acompanhar/${token}`);
  }, [token]);

  const text = `Olá ${customerFirstName}, aqui é da Assistec System. Acompanhe a ${number} (${device}) neste link: ${url}`;
  const wa = phone
    ? `https://wa.me/55${phone.replace(/\D/g, "").replace(/^55/, "")}?text=${encodeURIComponent(text)}`
    : null;

  return (
    <div className="space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Link do cliente
      </p>
      <p className="break-all rounded-xl border border-line bg-sidebar px-3 py-2 text-xs">{url || "…"}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            if (!url) return;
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
        {url && (
          <Button href={url} variant="ghost" size="sm">
            Ver como o cliente
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Só quem tem este link vê a OS. Notas internas, senha e custos não aparecem.
      </p>
    </div>
  );
}
