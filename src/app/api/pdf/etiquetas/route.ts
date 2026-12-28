export const dynamic = "force-dynamic";
import { getSessionFromRequest } from "@/lib/auth";
import { buildLabelsPdf } from "@/lib/pdf";
import { NextResponse } from "next/server";

// Etiquetas como documento próprio no tamanho exato do modelo
// (correção 27/12/2026): imprimir abre este PDF, salvar baixa o mesmo
// arquivo — nada de imprimir a tela do app.
export async function GET(req: Request) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const num = (key: string) => Number(q.get(key));
  try {
    const bytes = await buildLabelsPdf(
      (q.get("ids") || "").split(",").filter(Boolean),
      num("copies"),
      {
        mode: q.get("mode") === "folha" ? "folha" : "rolo",
        widthMm: num("w"),
        heightMm: num("h"),
        columns: num("cols"),
        gapXMm: num("gx"),
        gapYMm: num("gy"),
        marginTopMm: num("mt"),
        marginLeftMm: num("ml"),
        nameFontPt: num("nf"),
        priceFontPt: num("pf"),
      }
    );
    const download = q.get("download") === "1";
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="etiquetas.pdf"`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Erro ao gerar etiquetas" },
      { status: 400 }
    );
  }
}
