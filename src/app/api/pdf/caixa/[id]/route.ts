export const dynamic = "force-dynamic";
import { getSessionFromRequest } from "@/lib/auth";
import { buildCashReportPdf, parsePrintFormat } from "@/lib/pdf";
import { NextResponse } from "next/server";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const { id } = await ctx.params;
  const bytes = await buildCashReportPdf(id, parsePrintFormat(new URL(req.url).searchParams.get("format")));
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="caixa-${id}.pdf"`,
    },
  });
}
