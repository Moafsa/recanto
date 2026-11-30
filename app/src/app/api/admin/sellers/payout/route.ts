import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { payoutAll, payoutSeller, resolvePayout } from "@/lib/sellers";
import { payOutside, undoOutside } from "@/lib/pay-outside";

// Repasse manual (botão "Pagar agora": cada clique é um PIX real), resolução de repasse sem resposta e registro de pagamento por fora. Só ADMIN.
const schema = z.union([
  z.object({ action: z.literal("pay"), sellerId: z.string().optional() }),
  z.object({ action: z.literal("resolve"), payoutId: z.string(), sent: z.boolean() }),
  z.object({ action: z.literal("outside"), sellerId: z.string(), commissionIds: z.array(z.string()).min(1).max(1000), totalCents: z.number().int().min(1), date: z.string(), note: z.string().max(200) }),
  z.object({ action: z.literal("undoOutside"), payoutId: z.string() }),
]);

/** Itens a pagar de uma conta (para escolher o que foi pago por fora). */
export async function GET(req: Request) {
  if (!(await requireUser(["ADMIN"]))) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const rows = await db.commission.findMany({ where: { sellerId: new URL(req.url).searchParams.get("sellerId") ?? "", status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 1000 });
  return NextResponse.json({ items: rows.map((c) => ({ id: c.id, label: c.clientName || "—", amountCents: c.amountCents, at: c.createdAt })) });
}

export async function POST(req: Request) {
  const me = await requireUser(["ADMIN"]);
  if (!me) return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  const who = { userId: me.id, name: me.name || "Administrador" };
  if (b.data.action === "resolve") return NextResponse.json({ ok: await resolvePayout(b.data.payoutId, b.data.sent) });
  if (b.data.action === "outside" || b.data.action === "undoOutside") {
    const r = b.data.action === "outside" ? await payOutside(b.data, who) : await undoOutside(b.data.payoutId, who);
    return NextResponse.json(r.ok ? r : { error: r.message }, { status: r.ok ? 200 : 400 });
  }
  if (b.data.sellerId) { const r = await payoutSeller(b.data.sellerId); return NextResponse.json({ ok: r.ok, messages: [r.message] }); }
  return NextResponse.json({ ok: true, messages: await payoutAll() });
}
