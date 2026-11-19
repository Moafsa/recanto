import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const key = () => new TextEncoder().encode(process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me");

export async function proxy(req: NextRequest) {
  const token = req.cookies.get("rl_session")?.value;
  let ok = false;
  if (token) {
    try { await jwtVerify(token, key()); ok = true; } catch {}
  }
  if (!ok) {
    const url = new URL("/entrar", req.url);
    const { pathname, search } = req.nextUrl;
    if (pathname.startsWith("/portaria")) url.searchParams.set("next", pathname + search); // QR lido sem estar logado: volta para a mesma leitura depois do login
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

// A checagem de papel (ADMIN/STAFF/GATE) é feita nas próprias páginas/rotas.
export const config = { matcher: ["/painel/:path*", "/admin/:path*", "/portaria/:path*", "/portaria"] };
