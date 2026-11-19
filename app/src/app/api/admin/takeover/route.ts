import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { sendText } from "@/lib/conextbot";
import { chatWhere } from "@/lib/seller-scope";
import { claimLead } from "@/lib/sellers";

// Leo assume / devolve a conversa para a IA, ou responde manualmente pelo painel.
export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({ sessionId: z.string(), takeover: z.boolean().optional(), text: z.string().optional() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const s = await db.chatSession.findFirst({ where: { id: b.data.sessionId, ...chatWhere(me) } });
  if (!s) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Quem responde à mão assume a conversa (a IA para de responder até alguém devolver).
  if (s.leadId && (b.data.text || b.data.takeover === true)) { const cl = await claimLead(me, s.leadId); if (!cl.ok) return NextResponse.json({ error: cl.error }, { status: cl.status }); } // responder = chamar o lead = pegar
  const takeover = b.data.takeover ?? (b.data.text ? true : undefined);
  if (takeover !== undefined) await db.chatSession.update({ where: { id: s.id }, data: { humanTakeover: takeover, adminSeenAt: new Date() } });
  if (b.data.text) {
    await db.chatMessage.create({ data: { sessionId: s.id, role: "assistant", content: b.data.text } });
    if (s.channel === "WHATSAPP" && s.externalId) await sendText(s.externalId, b.data.text);
  }
  return NextResponse.json({ ok: true });
}
