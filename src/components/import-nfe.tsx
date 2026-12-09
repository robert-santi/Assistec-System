"use client";

import { importNfeFile } from "@/lib/actions/import-products";
import { Button } from "./ui";
import { useState } from "react";

export function ImportNfe() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setBusy(true);
        setMsg("");
        try {
          const res = await importNfeFile(fd);
          setMsg(`Importado: ${res.created} novos, ${res.updated} atualizados (estoque).`);
          e.currentTarget.reset();
        } catch (err) {
          setMsg(err instanceof Error ? err.message : "Falha na importação.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Importar da nota (XML / PDF)
      </p>
      <input
        name="file"
        type="file"
        accept=".xml,application/xml,text/xml,.pdf,application/pdf"
        required
        className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brass file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white"
      />
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? "Lendo nota…" : "Importar produtos"}
      </Button>
      {msg && <p className="text-xs text-muted">{msg}</p>}
      <p className="text-xs text-muted">
        Prefira o <strong>XML da NF-e</strong>. PDF (DANFE) é tentado, mas o XML traz SKU, EAN, NCM e quantidade certos.
      </p>
    </form>
  );
}
