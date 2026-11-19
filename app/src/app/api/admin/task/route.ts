import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/crm";
import { parseBrt } from "@/lib/time";
import { leadWhere, taskWhere, taskWriteWhere, isSeller } from "@/lib/seller-scope";
import { claimLead } from "@/lib/sellers";

// Prazo no horário de Brasília: "2026-10-15" (fim do dia) ou "2026-10-15T14:30".
const due = (s?: string | null) => (s ? (s.includes("T") ? parseBrt(s) : parseBrt(s, true)) : null);

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({ text: z.string().trim().min(2).max(300), dueAt: z.string().optional().nullable(), leadId: z.string().optional().nullable(), assigneeId: z.string().optional().nullable() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Descreva a tarefa" }, { status: 400 });
  const dueAt = due(b.data.dueAt);
  if (b.data.dueAt && !dueAt) return NextResponse.json({ error: "Prazo inválido" }, { status: 400 });
  if (b.data.leadId && !(await db.lead.findFirst({ where: { id: b.data.leadId, ...leadWhere(me) }, select: { id: true } }))) return NextResponse.json({ error: "Lead não encontrado" }, { status: 404 });
  if (b.data.leadId) { const cl = await claimLead(me, b.data.leadId); if (!cl.ok) return NextResponse.json({ error: cl.error }, { status: cl.status }); }
  const t = await db.task.create({ data: { text: b.data.text, dueAt, leadId: b.data.leadId || null, assigneeId: isSeller(me) ? me.id : b.data.assigneeId || me.id, createdById: me.id } });
  if (t.leadId) await logActivity(t.leadId, "SYSTEM", `Tarefa criada: ${t.text}`, me.id);
  return NextResponse.json({ ok: true, id: t.id });
}

export async function PATCH(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({ id: z.string(), done: z.boolean().optional(), text: z.string().trim().min(2).max(300).optional(), dueAt: z.string().nullable().optional() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const t = await db.task.findFirst({ where: { id: b.data.id, ...taskWriteWhere(me) } });
  if (!t) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (t.leadId) { const cl = await claimLead(me, t.leadId); if (!cl.ok) return NextResponse.json({ error: cl.error }, { status: cl.status }); }
  const dueAt = b.data.dueAt === undefined ? undefined : due(b.data.dueAt);
  if (b.data.dueAt && !dueAt) return NextResponse.json({ error: "Prazo inválido" }, { status: 400 });
  await db.task.update({ where: { id: t.id }, data: { text: b.data.text, dueAt, doneAt: b.data.done === undefined ? undefined : b.data.done ? new Date() : null } });
  if (b.data.done && t.leadId && !t.doneAt) await logActivity(t.leadId, "SYSTEM", `Tarefa concluída: ${t.text}`, me.id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const t = await db.task.findFirst({ where: { id, ...taskWriteWhere(me) } });
  if (!t) return NextResponse.json({ ok: true });
  if (t.leadId) { const cl = await claimLead(me, t.leadId); if (!cl.ok) return NextResponse.json({ error: cl.error }, { status: cl.status }); }
  await db.task.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
