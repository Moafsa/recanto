import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadValue } from "@/lib/crm";
import { phoneVariants } from "@/lib/phone";
import { leadWhere, POOL_STATUS, isSeller } from "@/lib/seller-scope";

// Ficha completa do lead: dados, linha do tempo, tarefas, conversa e (se já for sócio) o título.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  const lead = await db.lead.findFirst({
    where: { id, ...leadWhere(me) },
    include: {
      activities: { orderBy: { createdAt: "desc" }, take: 60 },
      tasks: { orderBy: [{ doneAt: { sort: "asc", nulls: "first" } }, { dueAt: { sort: "asc", nulls: "last" } }], take: 30 },
      chats: { orderBy: { updatedAt: "desc" }, take: 1, include: { messages: { orderBy: { createdAt: "desc" }, take: 40, include: { media: { select: { id: true, kind: true } } } } } },
    },
  });
  if (!lead) return NextResponse.json({ error: "not found" }, { status: 404 });
  const authors = await db.user.findMany({ where: { id: { in: lead.activities.map((a) => a.authorId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
  const name = new Map(authors.map((u) => [u.id, u.name]));
  const member = lead.phone || lead.email
    ? await db.user.findFirst({ where: { OR: [...(lead.phone ? [{ phone: { in: phoneVariants(lead.phone) } }] : []), ...(lead.email ? [{ email: lead.email.toLowerCase() }] : [])], titles: { some: {} } }, include: { titles: { select: { number: true, code: true, status: true }, take: 1 } } })
    : null;
  const chat = lead.chats[0];
  return NextResponse.json({
    lead: { pool: isSeller(me) && !lead.sellerId && POOL_STATUS.includes(lead.status), id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, status: lead.status, interest: lead.interest, valueCents: lead.valueCents, value: leadValue(lead), lostReason: lead.lostReason, temperature: lead.temperature, ownerId: lead.ownerId, createdAt: lead.createdAt, notes: lead.notes },
    activities: lead.activities.map((a) => ({ id: a.id, kind: a.kind, text: a.text, at: a.createdAt, by: a.authorId ? name.get(a.authorId) ?? null : null })),
    tasks: lead.tasks.map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt, doneAt: t.doneAt })),
    chat: chat ? { id: chat.id, channel: chat.channel, takeover: chat.humanTakeover, messages: chat.messages.slice().reverse().map((m) => ({ role: m.role, content: m.content, at: m.createdAt, media: m.media })) } : null,
    member: member ? { name: member.name, number: member.titles[0]?.code ?? (member.titles[0] ? String(member.titles[0].number).padStart(3, "0") : undefined), status: member.titles[0]?.status } : null,
  });
}
