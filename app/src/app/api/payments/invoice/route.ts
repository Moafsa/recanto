import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { chargeExisting } from "@/lib/asaas";
import { audit } from "@/lib/notices";

// O sócio gera o link de pagamento de uma cobrança sua que ainda não tem fatura (PIX, boleto ou cartão).
export async function POST(req: Request) {
  const me = await requireUser();
  if (!me) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = z.object({ paymentId: z.string(), billingType: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]).default("PIX") }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const p = await db.payment.findUnique({ where: { id: b.data.paymentId }, include: { title: { select: { holderId: true } } } });
  if (!p || p.title.holderId !== me.id) return NextResponse.json({ error: "Cobrança não encontrada" }, { status: 404 });
  try {
    const r = await chargeExisting(p.id, b.data.billingType);
    if (!r.reused) await audit({ actorId: me.id, channel: "PAINEL", action: "FATURA_GERADA", detail: `Cobrança ${p.id}, ${b.data.billingType}` });
    return NextResponse.json({ ok: true, payUrl: r.url, grossCents: r.grossCents, feeCents: r.feeCents });
  } catch (e) {
    const m = (e as Error).message;
    return NextResponse.json({ error: /CPF|em aberto/.test(m) ? m : "Não foi possível gerar a fatura agora. Tente de novo em instantes." }, { status: 502 });
  }
}
