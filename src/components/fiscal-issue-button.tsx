"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { validRecipientDocument } from "@/lib/fiscal-product";

// Emissão igual mercado: antes de emitir pergunta "CPF na nota?".
// CPF/CNPJ é opcional na NFC-e — "Sem CPF" emite sem identificação.
// Cliente cadastrado vem preenchido, mas dá para trocar ou apagar.
export function FiscalIssueButton({
  label,
  action,
  customerName,
  customerDocument,
  requireDocument = false,
}: {
  label: string;
  action: (formData: FormData) => Promise<void>;
  customerName?: string;
  customerDocument?: string;
  requireDocument?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [document, setDocument] = useState(customerDocument || "");
  const [name, setName] = useState(customerName || "");
  const invalid = document.trim() !== "" && !validRecipientDocument(document);
  const missing = requireDocument && document.trim() === "";

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="CPF na nota"
        >
          <form action={action} className="w-full max-w-sm rounded-2xl bg-paper p-5 shadow-xl">
            <p className="text-base font-bold text-ink">CPF na nota?</p>
            <p className="mt-1 text-sm text-muted">
              {requireDocument
                ? "A NF-e exige CPF/CNPJ do destinatário."
                : "Opcional, igual no mercado. Sem CPF a nota sai sem identificação."}
            </p>
            <label className="mt-4 block text-xs font-semibold text-muted">
              CPF / CNPJ (opcional)
              <input
                name="recipientDocument"
                value={document}
                onChange={(e) => setDocument(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                placeholder="000.000.000-00"
                className="mt-1 h-11 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-base outline-none focus:border-brass/60"
              />
            </label>
            {invalid && (
              <p className="mt-1 text-xs font-medium text-danger">
                CPF/CNPJ inválido — confira os dígitos ou emita sem CPF.
              </p>
            )}
            <label className="mt-3 block text-xs font-semibold text-muted">
              Nome (opcional)
              <input
                name="recipientName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                className="mt-1 h-11 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-sm outline-none focus:border-brass/60"
              />
            </label>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button type="submit" disabled={invalid || missing}>
                {document.trim() ? "Emitir com CPF" : "Emitir sem CPF"}
              </Button>
              {document.trim() !== "" && !requireDocument && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={(e) => {
                    const form = e.currentTarget.closest("form");
                    if (!form) return;
                    const doc = form.elements.namedItem("recipientDocument") as HTMLInputElement;
                    const nm = form.elements.namedItem("recipientName") as HTMLInputElement;
                    doc.value = "";
                    nm.value = "";
                    form.requestSubmit();
                  }}
                >
                  Sem CPF
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
