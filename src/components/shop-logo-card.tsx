"use client";

// Logo da loja: aparece no cabeçalho da OS, do orçamento e da nota/recibo
// (A4 e cupom). PNG ou JPG até 512 KB; guardada no banco, junto do backup.
import { useActionState, useState } from "react";
import { Button } from "./ui";
import {
  removeShopLogoAction,
  saveShopLogoAction,
  type ActionState,
} from "@/lib/actions/system";

export function ShopLogoCard({ shopLogo }: { shopLogo: string }) {
  const [saveState, saveAction, saving] = useActionState<ActionState, FormData>(
    saveShopLogoAction,
    {}
  );
  const [removeState, removeAction, removing] = useActionState<ActionState, FormData>(
    removeShopLogoAction,
    {}
  );
  const [preview, setPreview] = useState<string>("");
  const shown = preview || shopLogo;
  const state = saveState.error || saveState.message ? saveState : removeState;

  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        Logo da loja nos impressos
      </p>
      <p className="mb-3 text-sm text-muted">
        Sai no topo da ordem de serviço, do orçamento e da nota/recibo, ao lado
        do nome fantasia. PNG ou JPG, até 512 KB. Sem logo, o cabeçalho sai só
        com o nome e os dados da loja.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shown}
            alt="Logo da loja"
            className="h-20 w-20 rounded-xl border border-[var(--line)] bg-white object-contain p-1"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-[var(--line)] text-xs text-muted">
            Sem logo
          </div>
        )}
        <form action={saveAction} className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            name="logo"
            accept="image/png,image/jpeg"
            required
            className="text-sm text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-[var(--hover)] file:px-3 file:py-2 file:text-sm file:text-ink"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPreview(f ? URL.createObjectURL(f) : "");
            }}
          />
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? "Salvando..." : shopLogo ? "Trocar logo" : "Salvar logo"}
          </Button>
        </form>
        {shopLogo && (
          <form action={removeAction}>
            <Button type="submit" size="sm" variant="ghost" disabled={removing}>
              {removing ? "Removendo..." : "Remover"}
            </Button>
          </form>
        )}
      </div>
      {state.error && <p className="mt-3 text-sm text-danger">{state.error}</p>}
      {state.message && <p className="mt-3 text-sm text-ok">{state.message}</p>}
    </div>
  );
}
