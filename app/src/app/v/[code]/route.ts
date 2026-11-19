import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { SELLER_COOKIE, SELLER_COOKIE_DAYS } from "@/lib/sellers";

// Link de afiliado: /v/CODIGO grava o vendedor num cookie (60 dias) e leva ao site. Código inválido só abre o site.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const res = NextResponse.redirect(`${(await getConfig("APP_URL")) || new URL(req.url).origin}/`);
  const ok = /^[a-z0-9]{3,24}$/i.test(code) && (await db.seller.findFirst({ where: { code, active: true }, select: { id: true } }));
  if (ok) res.cookies.set(SELLER_COOKIE, code, { maxAge: SELLER_COOKIE_DAYS * 86400, path: "/", sameSite: "lax", httpOnly: true, secure: true });
  return res;
}
