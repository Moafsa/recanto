import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadWhere } from "@/lib/seller-scope";
import { claimLead } from "@/lib/sellers";

// "Pegar este cliente": o lead do pool passa a ser do vendedor (quem pega primeiro leva).
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireUser(["SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  if (!(await db.lead.findFirst({ where: { id, ...leadWhere(me) }, select: { id: true } }))) return NextResponse.json({ error: "Lead não encontrado" }, { status: 404 });
  const r = await claimLead(me, id);
  return r.ok ? NextResponse.json({ ok: true, claimed: r.claimed }) : NextResponse.json({ error: r.error }, { status: r.status });
}
