import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { canViewPhoto, canEditPhoto, isKind } from "@/lib/photo";
import { audit } from "@/lib/notices";

type Ctx = { params: Promise<{ kind: string; id: string }> };

// Foto: só quem tem permissão enxerga (a própria família e a equipe/portaria). Nunca pública.
export async function GET(_req: Request, ctx: Ctx) {
  const { kind: k, id } = await ctx.params;
  const kind = k.toUpperCase();
  const u = await getSessionUser();
  if (!u || !isKind(kind) || !(await canViewPhoto(u, kind, id))) return new NextResponse("Não autorizado", { status: 403 });
  const p = await db.photo.findUnique({ where: { ownerKind_ownerId: { ownerKind: kind, ownerId: id } } });
  if (!p) return new NextResponse("Sem foto", { status: 404 });
  return new NextResponse(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { kind: k, id } = await ctx.params;
  const kind = k.toUpperCase();
  const u = await getSessionUser();
  if (!u || !isKind(kind) || !(await canEditPhoto(u, kind, id))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await db.photo.deleteMany({ where: { ownerKind: kind, ownerId: id } });
  await audit({ actorId: u.id, channel: "PAINEL", action: "FOTO_REMOVIDA", detail: `${kind} ${id}` });
  return NextResponse.json({ ok: true });
}
