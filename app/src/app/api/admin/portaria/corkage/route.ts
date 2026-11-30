import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { brtDate } from "@/lib/time";
import { audit } from "@/lib/notices";
import { getPrices } from "@/lib/tickets";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), name: z.string().trim().min(2).max(80), payment: z.enum(["PIX", "DINHEIRO", "CARTAO"]) }),
  z.object({ action: z.literal("remove"), id: z.string() }), // corrigir lançamento errado: só ADMIN, com registro
]);

// Taxa de rolha recebida na portaria sem venda de ingresso (ex.: família de sócio).
export async function POST(req: Request) {
  const me = await requireUser(["ADMIN", "STAFF", "GATE"]);
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Informe o nome da família e o pagamento" }, { status: 400 });
  const d = b.data;
  if (d.action === "remove") {
    if (me.role !== "ADMIN") return NextResponse.json({ error: "Só o administrador apaga um lançamento" }, { status: 403 });
    const f = await db.corkageFee.findUnique({ where: { id: d.id } });
    if (!f) return NextResponse.json({ error: "Lançamento não encontrado" }, { status: 404 });
    await db.corkageFee.delete({ where: { id: f.id } });
    await audit({ actorId: me.id, channel: "PAINEL", action: "ROLHA_APAGADA", detail: `${f.date} ${f.name} ${f.cents} ${f.payment}` });
    return NextResponse.json({ ok: true });
  }
  const cents = (await getPrices()).corkage, date = brtDate();
  // clique repetido não lança duas vezes
  const dup = await db.corkageFee.findFirst({ where: { date, name: d.name, passId: null, createdAt: { gte: new Date(Date.now() - 60_000) } } });
  if (!dup) await db.corkageFee.create({ data: { date, name: d.name, cents, payment: d.payment, staffId: me.id } });
  return NextResponse.json({ ok: true, cents });
}
