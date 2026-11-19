import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { personalLink } from "@/lib/photo";

// O titular gera o link pessoal (carteirinha + foto) dele ou de um dependente. Vale durante a temporada, sem login.
export async function POST(req: Request) {
  const u = await getSessionUser();
  if (!u) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = z.object({ dependentId: z.string().optional(), self: z.boolean().optional(), rotate: z.boolean().optional() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success || (!b.data.dependentId && !b.data.self)) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  if (b.data.self) {
    const t = await db.title.findFirst({ where: { holderId: u.id, status: { not: "CANCELLED" } }, select: { validUntil: true } });
    if (!t) return NextResponse.json({ error: "Você ainda não tem título" }, { status: 404 });
    return NextResponse.json({ ok: true, url: await personalLink("U", u.id, b.data.rotate), name: u.name, validUntil: t.validUntil });
  }
  const d = await db.dependent.findUnique({ where: { id: b.data.dependentId! }, select: { name: true, title: { select: { holderId: true, validUntil: true } } } });
  if (!d || (d.title.holderId !== u.id && !["ADMIN", "STAFF"].includes(u.role))) return NextResponse.json({ error: "Dependente não encontrado" }, { status: 404 });
  return NextResponse.json({ ok: true, url: await personalLink("D", b.data.dependentId!, b.data.rotate), name: d.name, validUntil: d.title.validUntil });
}
