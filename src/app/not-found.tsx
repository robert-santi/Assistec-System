import { Button } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-8 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-brass">404</p>
      <h1 className="display mt-2 text-4xl text-ink">Página não encontrada</h1>
      <p className="mt-2 text-sm text-muted">Esse endereço não existe no Assistec System.</p>
      <Button href="/" className="mt-6">
        Voltar ao painel
      </Button>
    </div>
  );
}
