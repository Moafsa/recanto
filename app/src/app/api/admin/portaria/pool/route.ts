import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { brtDate } from "@/lib/time";
import { enterPool, poolView, upgradePool } from "@/lib/tickets";
import { makeToken } from "@/lib/portaria";

// Conferência na piscina. ?c=<QR> → quem pode entrar | sem parâmetro → ingressos de hoje (para quem perdeu o QR) | ?titleId= → sócio
export async function GET(req: Request) {
  if (!(await requireUser(["ADMIN", "STAFF", "GATE"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url), titleId = u.searchParams.get("titleId");
  const c = u.searchParams.get("c") || (titleId ? makeToken("T", titleId) : null);
  if (c) { const v = await poolView(c); return v ? NextResponse.json(v) : NextResponse.json({ error: "QR inválido ou de uma pessoa que não está mais na lista" }, { status: 404 }); }
  const passes = await db.dayPass.findMany({ where: { date: brtDate(new Date()) }, orderBy: { createdAt: "desc" }, take: 300, include: { people: { select: { name: true, pool: true } } } });
  return NextResponse.json({ passes: passes.map((p) => ({ token: makeToken("P", p.id), holder: p.holderName, phone: p.phone, names: p.people.map((x) => x.name), people: p.people.length, withPool: p.people.filter((x) => x.pool).length })) });
}

const schema = z.object({ token: z.string(), ids: z.array(z.string()).min(1).max(60), action: z.enum(["enter", "upgrade"]), payment: z.enum(["PIX", "DINHEIRO", "CARTAO"]).optional() });

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "GATE"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success || (b.data.action === "upgrade" && !b.data.payment)) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const d = b.data;
  const r = d.action === "enter" ? await enterPool(d.token, d.ids) : await upgradePool(d.token, d.ids, d.payment!, me.id);
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
