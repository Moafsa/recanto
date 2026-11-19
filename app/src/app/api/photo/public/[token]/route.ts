import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { resolvePhotoLink } from "@/lib/photo";

// Mostra ao dependente a foto atual dele, só com o link assinado.
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const p = await resolvePhotoLink((await ctx.params).token);
  if (!p) return new NextResponse("Link inválido", { status: 403 });
  const ph = await db.photo.findUnique({ where: { ownerKind_ownerId: { ownerKind: p.kind, ownerId: p.id } } });
  if (!ph) return new NextResponse("Sem foto", { status: 404 });
  return new NextResponse(new Uint8Array(ph.data), { headers: { "Content-Type": ph.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
