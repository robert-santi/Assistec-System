import { redirect } from "next/navigation";

// Rota antiga: "Notas fiscais" virou a aba Notas emitidas da Área
// Fiscal. Links e favoritos antigos continuam funcionando.
export default async function NotasFiscaisRedirect({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const { erro } = await searchParams;
  redirect(
    "/area-fiscal?aba=notas" + (erro ? `&erro=${encodeURIComponent(erro)}` : "")
  );
}
