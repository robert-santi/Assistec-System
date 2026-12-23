import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { canSeeFinance } from "@/lib/permissions";

// Download local de XML/PDF da nota fiscal (só admin/financeiro).
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; kind: string }> }
) {
  const session = await getSession();
  if (!session || !canSeeFinance(session.role)) {
    return NextResponse.json({ error: "Sem acesso." }, { status: 403 });
  }
  const { id, kind } = await params;
  const doc = await prisma.fiscalDocument.findUnique({ where: { id } });
  if (!doc) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  const filePath =
    kind === "xml" ? doc.xmlPath : kind === "pdf" ? doc.pdfPath : kind === "evento" ? doc.eventXmlPath : null;
  if (!filePath || !fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Arquivo ainda não disponível." }, { status: 404 });
  }
  const data = fs.readFileSync(filePath);
  const isPdf = filePath.endsWith(".pdf");
  return new NextResponse(data, {
    headers: {
      "Content-Type": isPdf ? "application/pdf" : "application/xml",
      "Content-Disposition": `attachment; filename="${doc.type.toLowerCase()}-${doc.series}-${doc.number}${path.extname(filePath)}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
