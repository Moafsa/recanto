import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadValue } from "@/lib/crm";
import { chatWhere, POOL_STATUS, isSeller } from "@/lib/seller-scope";

// Conversa completa. Abrir marca como vista (zera o contador de "precisa de você").
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  const s = await db.chatSession.findFirst({
    where: { id, ...chatWhere(me) },
    include: { lead: { include: { tasks: { where: { doneAt: null }, orderBy: { dueAt: "asc" }, take: 3 } } }, user: { select: { name: true, email: true, titles: { select: { number: true, code: true, status: true }, take: 1 } } }, messages: { orderBy: { createdAt: "asc" }, take: 300, include: { media: { select: { id: true, kind: true, mime: true } } } } },
  });
  if (!s) return NextResponse.json({ error: "not found" }, { status: 404 });
  await db.chatSession.update({ where: { id }, data: { adminSeenAt: new Date() }, select: { id: true } });
  return NextResponse.json({
    id: s.id, channel: s.channel, phone: s.channel === "WHATSAPP" ? s.externalId : null, takeover: s.humanTakeover,
    name: s.lead?.name || s.user?.name || (s.channel === "WHATSAPP" ? s.externalId : "Visitante do site"),
    messages: s.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, at: m.createdAt, media: m.media })),
    lead: s.lead ? { pool: isSeller(me) && !s.lead.sellerId && POOL_STATUS.includes(s.lead.status), id: s.lead.id, name: s.lead.name, status: s.lead.status, interest: s.lead.interest, value: leadValue(s.lead), email: s.lead.email, tasks: s.lead.tasks.map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt })) } : null,
    member: s.user?.titles[0] ? { number: s.user.titles[0].code ?? String(s.user.titles[0].number).padStart(3, "0"), status: s.user.titles[0].status } : null,
  });
}
