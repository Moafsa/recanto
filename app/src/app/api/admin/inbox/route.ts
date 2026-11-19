import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { displayMessage } from "@/lib/chat-display";
import { chatWhere } from "@/lib/seller-scope";

// Lista de conversas para a caixa de entrada. filter: all | need (precisam de você) | human | ai
export async function GET(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const u = new URL(req.url);
  const filter = u.searchParams.get("filter") || "all", q = (u.searchParams.get("q") || "").trim();
  const digits = q.replace(/\D/g, "");
  const sessions = await db.chatSession.findMany({
    where: { AND: [chatWhere(me), q ? { OR: [{ lead: { is: { name: { contains: q, mode: "insensitive" } } } }, { user: { is: { name: { contains: q, mode: "insensitive" } } } }, ...(digits.length >= 4 ? [{ externalId: { contains: digits } }] : [])] } : {}] },
    orderBy: { updatedAt: "desc" }, take: 120,
    include: { lead: { select: { id: true, name: true, status: true, notes: true } }, user: { select: { name: true } }, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { content: true, role: true, createdAt: true } } },
  });
  const rows = sessions.filter((s) => s.messages.length).map((s) => {
    const m = s.messages[0];
    const escalated = s.lead?.status === "NEGOTIATING" && !!s.lead.notes?.startsWith("Escalado");
    const unseen = m.role === "user" && (!s.adminSeenAt || s.adminSeenAt < m.createdAt);
    const needs = (s.humanTakeover || escalated) && unseen;
    return {
      id: s.id, channel: s.channel, name: s.lead?.name || s.user?.name || (s.channel === "WHATSAPP" ? s.externalId : "Visitante do site") || "Visitante",
      phone: s.channel === "WHATSAPP" ? s.externalId : null, snippet: (() => { const d = displayMessage(m.content); return ((d.label ? `[${d.label}] ` : "") + d.text).slice(0, 110); })(), lastRole: m.role, lastAt: m.createdAt, takeover: s.humanTakeover, escalated, unseen, needs, leadId: s.leadId,
    };
  }).sort((a, b) => +new Date(b.lastAt) - +new Date(a.lastAt)) // ordem pela última mensagem: abrir a conversa (adminSeenAt) não muda a posição
    .filter((r) => (filter === "need" ? r.needs : filter === "human" ? r.takeover : filter === "ai" ? !r.takeover : true));
  return NextResponse.json({ rows });
}
