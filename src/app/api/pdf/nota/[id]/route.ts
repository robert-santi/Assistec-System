export const dynamic = "force-dynamic";
import { getSessionFromRequest } from "@/lib/auth";
import { canSeeFinance } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { buildInvoicePdf, parsePrintFormat } from "@/lib/pdf";
import { NextResponse } from "next/server";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const me = await prisma.user.findUnique({
    where: { id: session.id },
    select: { role: true, active: true },
  });
  if (!me?.active || !canSeeFinance(me.role)) {
    return NextResponse.json({ error: "sem acesso" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const bytes = await buildInvoicePdf(id, parsePrintFormat(new URL(req.url).searchParams.get("format")));
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="nota-${id}.pdf"`,
    },
  });
}
