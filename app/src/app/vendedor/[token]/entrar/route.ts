import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { createSession } from "@/lib/session";
import { resolveSellerToken } from "@/lib/sellers";

// Entra no sistema como vendedor com o link assinado (sem senha): abre uma sessão de 14 dias que só enxerga os clientes dele.
// "Trocar link" no admin (linkVer) derruba esta sessão junto com o link.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const base = ((await getConfig("APP_URL")) || new URL(req.url).origin).replace(/\/$/, "");
  const seller = await resolveSellerToken(token);
  if (!seller || !seller.active) return NextResponse.redirect(`${base}/vendedor/${encodeURIComponent(token)}`);
  let userId = seller.userId;
  if (!userId) {
    const u = await db.user.create({ data: { name: seller.name, role: "SELLER" } }); // conta própria, sem telefone/e-mail: não se mistura com cadastro de sócio
    userId = u.id;
    await db.seller.update({ where: { id: seller.id }, data: { userId } });
  }
  await createSession(userId, 24 * 14, { sv: seller.linkVer });
  return NextResponse.redirect(`${base}/admin/pipeline`);
}
