import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadValue } from "@/lib/crm";
import { displayMessage } from "@/lib/chat-display";
import Kanban, { type LeadCard } from "./kanban";

export const dynamic = "force-dynamic";

export default async function Pipeline() {
  const me = await requireUser(["ADMIN", "STAFF"]);
  const [leads, staff] = await Promise.all([
    db.lead.findMany({
      orderBy: { updatedAt: "desc" }, take: 600,
      include: {
        owner: { select: { name: true } },
        tasks: { where: { doneAt: null }, orderBy: { dueAt: { sort: "asc", nulls: "last" } }, take: 1 },
        chats: { orderBy: { updatedAt: "desc" }, take: 1, select: { id: true, humanTakeover: true, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { content: true, role: true, createdAt: true } } } },
      },
    }),
    db.user.findMany({ where: { role: { in: ["ADMIN", "STAFF"] } }, select: { id: true, name: true, email: true } }),
  ]);
  const cards: LeadCard[] = leads.map((l) => {
    const c = l.chats[0], m = c?.messages[0], t = l.tasks[0];
    return {
      id: l.id, name: l.name, phone: l.phone, email: l.email, source: l.source, interest: l.interest, status: l.status as LeadCard["status"],
      value: leadValue(l), valueCents: l.valueCents, createdAt: l.createdAt.toISOString(), lastAt: (m?.createdAt ?? l.updatedAt).toISOString(),
      snippet: m ? (() => { const d = displayMessage(m.content); return (d.label ? `[${d.label}] ` : "") + d.text; })() : null, lastRole: m?.role ?? null, taskDue: t?.dueAt?.toISOString() ?? null, taskText: t?.text ?? null,
      ownerId: l.ownerId, ownerName: l.owner?.name ?? null, chatId: c?.id ?? null, takeover: !!c?.humanTakeover, lostReason: l.lostReason,
    };
  });
  return <Kanban initial={cards} staff={staff.map((s) => ({ id: s.id, name: s.name || s.email || "Sem nome" }))} meId={me?.id ?? ""} />;
}
