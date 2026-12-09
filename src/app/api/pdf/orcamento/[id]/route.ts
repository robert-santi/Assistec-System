import { getSession } from "@/lib/auth";
import { buildQuotePdf } from "@/lib/pdf";
import { NextResponse } from "next/server";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const { id } = await ctx.params;
  const bytes = await buildQuotePdf(id);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="orcamento-${id}.pdf"`,
    },
  });
}
