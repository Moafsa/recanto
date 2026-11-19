import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { chargeRenewal } from "@/lib/asaas";
import { audit } from "@/lib/notices";

export async function POST(req: Request) {
  const me = await requireUser();
  if (!me) return NextResponse.json({ error: "Faça login" }, { status: 401 });
  const b = z.object({ titleId: z.string(), billingType: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]).default("PIX") }).safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const t = await db.title.findUnique({ where: { id: b.data.titleId }, include: { holder: true } });
  if (!t || t.holderId !== me.id || t.status === "CANCELLED" || t.status === "PENDING") return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  const cpf = t.holder.cpf;
  if (!cpf) return NextResponse.json({ error: "Complete o CPF em Meus dados antes de renovar." }, { status: 400 });
  try {
    const r = await chargeRenewal(t.id, cpf, b.data.billingType);
    if (!r.reused) await audit({ actorId: me.id, channel: "PAINEL", action: "RENOVACAO_GERADA", detail: `Título ${t.code ?? t.number}, ${b.data.billingType}` });
    return NextResponse.json({ ok: true, payUrl: r.url, grossCents: r.grossCents, feeCents: r.feeCents });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message.includes("valor da renovação") ? "A renovação ainda não está disponível. Fale com o parque." : "Não foi possível gerar a cobrança agora. Tente de novo em instantes." }, { status: 502 });
  }
}
