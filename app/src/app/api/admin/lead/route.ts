import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { logActivity } from "@/lib/crm";
import { phoneVariants } from "@/lib/phone";
import { leadWhere, isSeller } from "@/lib/seller-scope";
import { claimLead } from "@/lib/sellers";
import { interest as interestL, leadStatus } from "@/lib/labels";

const STATUS = z.enum(["NEW", "CONTACTED", "NEGOTIATING", "WON", "LOST"]);
const INTEREST = z.enum(["TITULO", "DIARIA", "FESTA", "CAMPING", "OUTRO"]);
const digits = (s?: string | null) => (s ?? "").replace(/\D/g, "");

// Novo lead cadastrado à mão (balcão, telefone, indicação). Evita duplicar pelo telefone.
export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({
    name: z.string().trim().max(120).optional(), phone: z.string().optional(), email: z.string().trim().email().optional().or(z.literal("")),
    interest: INTEREST.optional(), valueCents: z.number().int().min(0).max(100_000_000).optional(), notes: z.string().max(2000).optional(), source: z.enum(["MANUAL", "INSTAGRAM"]).default("MANUAL"),
  }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const phone = digits(b.data.phone) || null;
  if (!b.data.name && !phone) return NextResponse.json({ error: "Informe pelo menos o nome ou o telefone" }, { status: 400 });
  if (phone) {
    const dup = await db.lead.findFirst({ where: { phone: { in: phoneVariants(phone) } } });
    if (dup && isSeller(me) && dup.sellerId !== me.sellerId) return NextResponse.json({ error: "Este telefone já está cadastrado no parque (outro vendedor ou atendimento). Fale com o administrador." }, { status: 409 });
    if (dup) return NextResponse.json({ ok: true, id: dup.id, existing: true });
  }
  const lead = await db.lead.create({ data: { name: b.data.name || null, phone, email: b.data.email || null, interest: b.data.interest ?? null, valueCents: b.data.valueCents ?? null, notes: b.data.notes || null, source: b.data.source, ownerId: me.id, sellerId: isSeller(me) ? me.sellerId : null } });
  await logActivity(lead.id, "SYSTEM", `Lead criado por ${me.name || "equipe"}.`, me.id);
  return NextResponse.json({ ok: true, id: lead.id });
}

export async function PATCH(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "SELLER"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({
    id: z.string(), status: STATUS.optional(), name: z.string().trim().max(120).optional(), phone: z.string().optional(), email: z.string().trim().optional(),
    interest: INTEREST.nullable().optional(), valueCents: z.number().int().min(0).max(100_000_000).nullable().optional(), ownerId: z.string().nullable().optional(),
    lostReason: z.string().trim().max(300).optional(), notes: z.string().max(2000).optional(),
  }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const cur = await db.lead.findFirst({ where: { id: b.data.id, ...leadWhere(me) } });
  if (!cur) return NextResponse.json({ error: "Lead não encontrado" }, { status: 404 });
  const d = b.data;
  if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return NextResponse.json({ error: "E-mail inválido" }, { status: 400 });
  if (d.status === "LOST" && cur.status !== "LOST" && !d.lostReason) return NextResponse.json({ error: "Informe o motivo da perda" }, { status: 400 });

  const data: Record<string, unknown> = {};
  if (d.status) { data.status = d.status; data.lostReason = d.status === "LOST" ? d.lostReason ?? cur.lostReason : null; }
  if (d.name !== undefined) data.name = d.name || null;
  if (d.phone !== undefined) data.phone = digits(d.phone) || null;
  if (d.email !== undefined) data.email = d.email || null;
  if (d.interest !== undefined) data.interest = d.interest;
  if (d.valueCents !== undefined) data.valueCents = d.valueCents;
  if (d.ownerId !== undefined && !isSeller(me)) data.ownerId = d.ownerId;
  if (d.notes !== undefined) data.notes = d.notes || null;
  const cl = await claimLead(me, cur.id); // mexer num lead do pool = pegar o lead
  if (!cl.ok) return NextResponse.json({ error: cl.error }, { status: cl.status });
  await db.lead.update({ where: { id: cur.id }, data });

  if (d.status && d.status !== cur.status) {
    await logActivity(cur.id, "STATUS", `${leadStatus[cur.status] ?? cur.status} → ${leadStatus[d.status]}${d.status === "LOST" && d.lostReason ? `. Motivo: ${d.lostReason}` : ""}`, me.id);
  }
  const edits: string[] = [];
  if (d.interest !== undefined && d.interest !== cur.interest) edits.push(`Interesse: ${interestL[d.interest ?? ""] ?? "nenhum"}`);
  if (d.valueCents !== undefined && d.valueCents !== cur.valueCents) edits.push(`Valor estimado: ${d.valueCents === null ? "padrão" : (d.valueCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`);
  if (d.ownerId !== undefined && d.ownerId !== cur.ownerId) edits.push("Responsável alterado");
  if (edits.length) await logActivity(cur.id, "EDIT", edits.join(". "), me.id);
  return NextResponse.json({ ok: true });
}
