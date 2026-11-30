import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PARK, brl } from "@/lib/park";
import { logActivity } from "@/lib/crm";
import { phoneVariants, normalizePhone } from "@/lib/phone";
import { parseBrt, brtDate } from "@/lib/time";
import { accrueDailyCommission } from "@/lib/sellers";
import { getPrices, passUrl } from "@/lib/tickets";
import { sellerOfPhone } from "@/lib/extras";
import { unitPrice } from "@/lib/ticket-prices";
import { makeToken } from "@/lib/portaria";
import { sendText } from "@/lib/conextbot";

// Venda do ingresso na portaria: registra a família, gera o QR e, com nome ou telefone, cria lead no CRM
// com tarefa para oferecer o título de sócio.
const schema = z.object({
  name: z.string().trim().max(120).optional(), phone: z.string().optional(),
  people: z.array(z.object({ name: z.string().trim().max(80).optional(), kind: z.enum(["ADULT", "CHILD"]), pool: z.boolean() })).min(1).max(60),
  corkage: z.boolean().optional(),
  sellerId: z.string().optional(), // indicado pela portaria
  payment: z.enum(["PIX", "DINHEIRO", "CARTAO"]).default("PIX"), note: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "GATE"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Informe quem está entrando" }, { status: 400 });
  const d = b.data, digits = (d.phone ?? "").replace(/\D/g, ""), phone = normalizePhone(digits) ?? (digits || null); // com DDI 55, como no resto do sistema
  const prices = await getPrices();
  const count = { ADULT: 0, CHILD: 0 };
  const rows = d.people.map((p, i) => {
    const n = ++count[p.kind];
    const pool = prices.split ? p.pool : true;
    return { name: p.name || (i === 0 && d.name) || `${p.kind === "CHILD" ? "Criança" : "Adulto"} ${n}`, kind: p.kind, pool, paidCents: unitPrice(prices, p.kind, pool, d.payment) };
  });
  const total = rows.reduce((s, r) => s + r.paidCents, 0), withPool = rows.filter((r) => r.pool).length;
  const mix = prices.split ? ` (${withPool} com piscina, ${rows.length - withPool} só parque)` : "";

  let leadId: string | null = null, isMember = false;
  if (d.name || phone) {
    isMember = !!phone && !!(await db.user.findFirst({ where: { phone: { in: phoneVariants(phone) }, titles: { some: { status: { in: ["ACTIVE", "OVERDUE"] } } } } }));
    const found = phone ? await db.lead.findFirst({ where: { phone: { in: phoneVariants(phone) } } }) : null;
    const lead = found ?? await db.lead.create({ data: { name: d.name || null, phone, source: "PORTARIA", interest: "DIARIA", status: "CONTACTED", ownerId: me.id } });
    if (found && !found.name && d.name) await db.lead.update({ where: { id: found.id }, data: { name: d.name } });
    if (found && found.status === "NEW") await db.lead.update({ where: { id: found.id }, data: { status: "CONTACTED" } });
    leadId = lead.id;
    await logActivity(lead.id, "SYSTEM", `Visitou o parque (diária): ${count.ADULT} adulto(s) e ${count.CHILD} criança(s)${mix}, ${d.payment.toLowerCase()}, ${brl(total)}.${d.note ? ` Obs.: ${d.note}` : ""}`, me.id);
    if (!isMember && !(await db.task.findFirst({ where: { leadId: lead.id, doneAt: null, text: { startsWith: "Oferecer título" } } })))
      await db.task.create({ data: { leadId: lead.id, text: "Oferecer título de sócio (visitou o parque)", dueAt: parseBrt(`${brtDate(new Date(Date.now() + 86400000))}T10:00`) } });
  }
  const holder = d.name || rows[0].name;
  // cliente que já tem vendedor continua dele (só o administrador muda); sem vínculo, vale o que a portaria indicar
  const linked = (leadId ? (await db.lead.findUnique({ where: { id: leadId }, select: { sellerId: true } }))?.sellerId : null) ?? (await sellerOfPhone(phone));
  const chosen = d.sellerId ? await db.seller.findFirst({ where: { id: d.sellerId, active: true }, select: { id: true } }) : null;
  const sellerId = linked ?? chosen?.id ?? null;
  if (!linked && sellerId && leadId) await db.lead.updateMany({ where: { id: leadId, sellerId: null }, data: { sellerId } });
  const seller = sellerId ? await db.seller.findUnique({ where: { id: sellerId }, select: { name: true } }) : null;
  const pass = await db.dayPass.create({ data: { date: brtDate(new Date()), holderName: holder, phone, payment: d.payment, totalCents: total, leadId, sellerId, staffId: me.id, people: { create: rows } } });
  const entry = await db.entry.create({ data: { kind: "VISITOR", personName: d.name || "Visitante", result: "OK", reason: `${d.payment} ${brl(total)}${mix}${d.note ? ` · ${d.note}` : ""}`, method: "MANUAL", staffId: me.id, leadId, passId: pass.id, adults: count.ADULT, children: count.CHILD, valueCents: total } });
  await accrueDailyCommission(entry.id, { exact: true, sellerId, leadId, phone, name: holder, totalCents: total }).catch((e) => console.error("[comissao]", e));

  // a rolha é lançada à parte: não entra no valor do ingresso nem na comissão
  const corkageCents = d.corkage ? prices.corkage : 0;
  if (corkageCents) await db.corkageFee.create({ data: { date: pass.date, name: holder, cents: corkageCents, payment: d.payment, passId: pass.id, staffId: me.id } });
  const link = await passUrl(pass.id);
  const text = `Ingresso do ${PARK.name} para hoje (${brtDate(new Date()).split("-").reverse().join("/")}). Abra o link e mostre o QR da família na entrada da piscina: ${link}`;
  const wa = phone && normalizePhone(phone);
  // Fora da janela de 24 h o WhatsApp pode não entregar: por isso a tela da portaria também mostra o QR e o botão de envio manual.
  let sent = false;
  if (wa) sent = await sendText(wa, text).then(() => true).catch((e) => { console.error("[ingresso]", e instanceof Error ? e.message : e); return false; });
  return NextResponse.json({ ok: true, seller: seller?.name ?? null, sellerKept: !!d.sellerId && !!linked && linked !== d.sellerId, total: total + corkageCents, corkage: corkageCents, lead: !!leadId, member: isMember, token: makeToken("P", pass.id), link, sent, whatsapp: wa ? `https://wa.me/${wa}?text=${encodeURIComponent(text)}` : null, withPool, people: rows.length });
}
