import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/crm";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireUser(["ADMIN", "STAFF"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  const b = z.object({ text: z.string().trim().min(1).max(2000) }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Escreva a anotação" }, { status: 400 });
  if (!(await db.lead.findUnique({ where: { id }, select: { id: true } }))) return NextResponse.json({ error: "not found" }, { status: 404 });
  const a = await logActivity(id, "NOTE", b.data.text, me.id);
  await db.lead.update({ where: { id }, data: { updatedAt: new Date() } });
  return NextResponse.json({ ok: true, id: a.id });
}
