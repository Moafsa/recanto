import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { sellerAccessUrl } from "@/lib/sellers";

// Gera um novo link de acesso do vendedor (o anterior deixa de valer).
export async function POST(req: Request) {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = z.object({ id: z.string() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  const url = await sellerAccessUrl(b.data.id, true);
  return url ? NextResponse.json({ ok: true, url }) : NextResponse.json({ error: "Vendedor não encontrado" }, { status: 404 });
}
