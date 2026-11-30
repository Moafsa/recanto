import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { savePrices } from "@/lib/tickets";
import { audit } from "@/lib/notices";

const cents = z.number().int().min(100).max(1_000_000);
const ticketSchema = z.object({ split: z.boolean(), corkage: cents, parkAdultPix: cents, parkAdultCash: cents, parkChildPix: cents, parkChildCash: cents, poolAdultPix: cents, poolAdultCash: cents, poolChildPix: cents, poolChildCash: cents });

export async function POST(req: Request) {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = z.object({ promoLimit: z.number().int().min(0).max(5000).optional(), renewalCents: z.number().int().min(100).max(100_000_000).optional(), tickets: ticketSchema.optional() }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  if (b.data.promoLimit !== undefined) await db.setting.upsert({ where: { key: "promoLimit" }, update: { value: String(b.data.promoLimit) }, create: { key: "promoLimit", value: String(b.data.promoLimit) } });
  if (b.data.renewalCents !== undefined) await db.setting.upsert({ where: { key: "renewalCents" }, update: { value: String(b.data.renewalCents) }, create: { key: "renewalCents", value: String(b.data.renewalCents) } });
  if (b.data.tickets) {
    await savePrices(b.data.tickets);
    await audit({ actorId: null, channel: "PAINEL", action: "INGRESSOS_PRECOS", detail: JSON.stringify(b.data.tickets) });
  }
  return NextResponse.json({ ok: true });
}
