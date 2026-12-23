import { getSession } from "@/lib/auth";
import { detectImageMime } from "@/lib/image-mime";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "auth" }, { status: 401 });
  const { id } = await ctx.params;
  const photo = await prisma.workOrderPhoto.findUnique({ where: { id } });
  if (!photo) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Content-Type derivado dos bytes reais, nunca do mime gravado/cliente:
  // foto antiga maliciosa (HTML/SVG disfarçado) não é servida como página.
  const mime = detectImageMime(photo.data);
  if (!mime) {
    return NextResponse.json(
      { error: "arquivo de foto inválido" },
      {
        status: 415,
        headers: {
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        },
      }
    );
  }
  const ext = mime === "image/jpeg" ? "jpg" : mime.slice("image/".length);
  return new NextResponse(new Uint8Array(photo.data), {
    headers: {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": `inline; filename="foto-os.${ext}"`,
      "Cache-Control": "private, max-age=86400",
    },
  });
}
