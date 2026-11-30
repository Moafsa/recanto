import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { addMembers, newGroup, setGroupDeal, LOCKED, lockedMsg } from "@/lib/groups";
import { cancelGroup, dropFullInvoice, refreshGroup } from "@/lib/group-pay";

// Gestão de grupos de visitação no painel. Valores só ADMIN; lista e cadastro também STAFF.
const money = z.number().min(0).max(100000);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: z.string().trim().min(2).max(80), visitDate: z.string().optional(), note: z.string().max(300).optional(), pool: z.boolean().optional() }),
  z.object({ action: z.literal("update"), id: z.string(), name: z.string().trim().min(2).max(80), visitDate: z.string().optional(), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("prices"), id: z.string(), adult: money, child: money, discount: money, fixed: money.nullable(), corkage: z.boolean() }),
  z.object({ action: z.literal("add"), id: z.string(), name: z.string().trim().min(2).max(80), phone: z.string().optional(), child: z.boolean().optional() }),
  z.object({ action: z.literal("remove"), id: z.string(), memberId: z.string() }),
  z.object({ action: z.literal("cancel"), id: z.string() }),
]);

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Confira os dados" }, { status: 400 });
  const d = b.data;
  if (d.action === "create") { const g = await newGroup({ name: d.name, visitDate: d.visitDate, note: d.note, pool: d.pool, createdById: me.id }); return NextResponse.json({ ok: true, id: g.id }); }
  const g = await db.group.findUnique({ where: { id: d.id } });
  if (!g) return NextResponse.json({ error: "Grupo não encontrado" }, { status: 404 });
  if (d.action === "update") await db.group.update({ where: { id: g.id }, data: { name: d.name, visitDate: d.visitDate && /^\d{4}-\d{2}-\d{2}$/.test(d.visitDate) ? d.visitDate : null, note: d.note || null } });
  else if (d.action === "prices") {
    if (me.role !== "ADMIN") return NextResponse.json({ error: "Só administrador altera valores" }, { status: 403 });
    if (LOCKED.includes(g.status)) return NextResponse.json({ error: lockedMsg(g.status) }, { status: 400 });
    if (!(await dropFullInvoice(g.id))) return NextResponse.json({ error: "Não consegui cancelar a cobrança em aberto no Asaas. Nada foi alterado." }, { status: 502 });
    const deal = await setGroupDeal(g.id, { fixedCents: d.fixed === null ? null : Math.round(d.fixed * 100), corkage: d.corkage });
    if (!deal.ok) return NextResponse.json({ error: deal.message }, { status: 400 });
    await db.group.update({ where: { id: g.id }, data: { adultCents: Math.round(d.adult * 100), childCents: Math.round(d.child * 100), discountCents: Math.round(d.discount * 100) } });
    await refreshGroup(g.id);
  } else if (d.action === "add") {
    const r = await addMembers(g.id, [{ nome: d.name, telefone: d.phone, tipo: d.child ? "CRIANCA" : "ADULTO" }]);
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
  } else if (d.action === "remove") {
    if (LOCKED.includes(g.status) && me.role !== "ADMIN") return NextResponse.json({ error: lockedMsg(g.status) }, { status: 403 });
    if (await db.groupMember.findFirst({ where: { id: d.memberId, groupId: g.id, paymentId: { not: null } } })) return NextResponse.json({ error: "Esta pessoa tem pagamento ou link lançado: cancele o link ou estorne antes." }, { status: 400 });
    await db.groupMember.deleteMany({ where: { id: d.memberId, groupId: g.id } });
    await refreshGroup(g.id);
  } else if (d.action === "cancel") {
    const r = await cancelGroup(g.id);
    if (!r.ok) return NextResponse.json({ error: r.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
