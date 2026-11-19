import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { DAILY, brl } from "@/lib/park";
import { logActivity } from "@/lib/crm";
import { phoneVariants } from "@/lib/phone";
import { parseBrt, brtDate } from "@/lib/time";
import { accrueDailyCommission } from "@/lib/sellers";

// Entrada de visitante (diária). Com nome ou telefone vira lead no CRM, com tarefa para oferecer o título de sócio.
const schema = z.object({
  name: z.string().trim().max(120).optional(), phone: z.string().optional(), adults: z.number().int().min(0).max(60), children: z.number().int().min(0).max(60),
  payment: z.enum(["PIX", "DINHEIRO", "CARTAO"]).default("PIX"), note: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "GATE"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success || b.data.adults + b.data.children < 1) return NextResponse.json({ error: "Informe quantos adultos e crianças entraram" }, { status: 400 });
  const d = b.data, phone = (d.phone ?? "").replace(/\D/g, "") || null;
  const cash = d.payment === "DINHEIRO";
  const total = d.adults * (cash ? DAILY.adultCash : DAILY.adultPix) * 100 + d.children * (cash ? DAILY.childCash : DAILY.childPix) * 100;

  let leadId: string | null = null, isMember = false;
  if (d.name || phone) {
    isMember = !!phone && !!(await db.user.findFirst({ where: { phone: { in: phoneVariants(phone) }, titles: { some: { status: { in: ["ACTIVE", "OVERDUE"] } } } } }));
    const found = phone ? await db.lead.findFirst({ where: { phone: { in: phoneVariants(phone) } } }) : null;
    const lead = found ?? await db.lead.create({ data: { name: d.name || null, phone, source: "PORTARIA", interest: "DIARIA", status: "CONTACTED", ownerId: me.id } });
    if (found && !found.name && d.name) await db.lead.update({ where: { id: found.id }, data: { name: d.name } });
    if (found && found.status === "NEW") await db.lead.update({ where: { id: found.id }, data: { status: "CONTACTED" } });
    leadId = lead.id;
    await logActivity(lead.id, "SYSTEM", `Visitou o parque (diária): ${d.adults} adulto(s) e ${d.children} criança(s), ${d.payment.toLowerCase()}, ${brl(total)}.${d.note ? ` Obs.: ${d.note}` : ""}`, me.id);
    if (!isMember && !(await db.task.findFirst({ where: { leadId: lead.id, doneAt: null, text: { startsWith: "Oferecer título" } } })))
      await db.task.create({ data: { leadId: lead.id, text: "Oferecer título de sócio (visitou o parque)", dueAt: parseBrt(`${brtDate(new Date(Date.now() + 86400000))}T10:00`) } });
  }
  const entry = await db.entry.create({ data: { kind: "VISITOR", personName: d.name || "Visitante", result: "OK", reason: `${d.payment} ${brl(total)}${d.note ? ` · ${d.note}` : ""}`, method: "MANUAL", staffId: me.id, leadId, adults: d.adults, children: d.children, valueCents: total } });
  await accrueDailyCommission(entry.id, { leadId, phone, name: d.name || null, totalCents: total }).catch((e) => console.error("[comissao]", e));
  return NextResponse.json({ ok: true, total, lead: !!leadId, member: isMember });
}
