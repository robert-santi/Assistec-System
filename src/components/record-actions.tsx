"use client";

import { Button } from "./ui";

export function RecordActions({
  active,
  inactivate,
  activate,
  destroy,
}: {
  active: boolean;
  inactivate: (formData: FormData) => void | Promise<void>;
  activate: (formData: FormData) => void | Promise<void>;
  destroy: (formData: FormData) => void | Promise<void>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {active ? (
        <form action={inactivate}>
          <Button type="submit" variant="outline" size="sm">
            Inativar
          </Button>
        </form>
      ) : (
        <form action={activate}>
          <Button type="submit" variant="secondary" size="sm">
            Reativar
          </Button>
        </form>
      )}
      <form
        action={destroy}
        onSubmit={(e) => {
          if (!confirm("Excluir este cadastro? Se já tiver histórico, ele só será inativado.")) {
            e.preventDefault();
          }
        }}
      >
        <Button type="submit" variant="danger" size="sm">
          Excluir
        </Button>
      </form>
    </div>
  );
}
