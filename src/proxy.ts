import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";

const PUBLIC = ["/login", "/setup", "/acompanhar", "/ativacao", "/recuperar-senha"];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico" ||
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest" ||
    pathname.startsWith("/images") ||
    /\.(png|jpe?g|gif|svg|webp|ico|woff2?|webmanifest)$/i.test(pathname)
  ) {
    return NextResponse.next();
  }
  const token = req.cookies.get("ast_session")?.value;
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!token && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (token) {
    try {
      await jwtVerify(
        token,
        new TextEncoder().encode(
          process.env.AUTH_SECRET || ""
        )
      );
      if (pathname === "/login" || pathname.startsWith("/login/")) {
        // Sessão revogada/inativada: o servidor manda para cá com
        // ?expirada=1 porque o JWT ainda é válido na assinatura, mas não
        // vale mais no banco. Limpa o cookie e mostra o login — sem
        // isso, /login devolveria para "/" em loop.
        if (req.nextUrl.searchParams.has("expirada")) {
          const res = NextResponse.next();
          res.cookies.delete("ast_session");
          return res;
        }
        const url = req.nextUrl.clone();
        url.pathname = "/";
        return NextResponse.redirect(url);
      }
    } catch {
      const res = NextResponse.redirect(new URL("/login", req.url));
      res.cookies.delete("ast_session");
      return res;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.png|logo-transparente.png|icon.png|icon-192.png|sw.js|manifest.webmanifest).*)"],
};
