import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { syncTitleStatus } from "@/lib/titles";
import { asaas, deleteAsaasPayment } from "@/lib/asaas";

// Baixa manual (dinheiro/PIX direto), cancelamento ou reabertura de cobrança.
const schema = z.object({ id: z.string(), action: z.enum(["RECEIVE", "CANCEL", "REOPEN"]) });

export async function POST(req: Request) {
  if (!(await requireUser(["ADMIN", "STAFF"]))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = schema.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const p = await db.payment.findUnique({ where: { id: b.data.id } });
  if (!p) return NextResponse.json({ error: "not found" }, { status: 404 });

  // Cobrança do Asaas: o Asaas é atualizado ANTES; se falhar, nada muda aqui (para não continuar cobrando).
  let note: string | undefined;
  if (p.asaasId) {
    if (b.data.action === "CANCEL") {
      if (p.status === "RECEIVED") return NextResponse.json({ error: "Cobrança já paga no Asaas: não dá para cancelar, só estornar lá." }, { status: 409 });
      const r = await deleteAsaasPayment(p.asaasId);
      if (!r.ok) return NextResponse.json({ error: `Não foi possível cancelar no Asaas: ${r.error}. Nada foi alterado.` }, { status: 502 });
    } else if (b.data.action === "RECEIVE" && p.status !== "RECEIVED") {
      try { await asaas(`/payments/${p.asaasId}/receiveInCash`, { method: "POST", body: JSON.stringify({ paymentDate: new Date().toISOString().slice(0, 10), value: (p.valueCents + p.feeCents) / 100, notifyCustomer: false }) }); }
      catch (e) { return NextResponse.json({ error: `O Asaas não aceitou a baixa manual (${(e as Error).message.slice(0, 160)}). Nada foi alterado; para a cobrança não seguir ativa, cancele-a.` }, { status: 502 }); }
    } else if (b.data.action === "REOPEN" && p.status === "CANCELLED") {
      try { await asaas(`/payments/${p.asaasId}/restore`, { method: "POST" }); }
      catch (e) { return NextResponse.json({ error: `Não foi possível reativar no Asaas (${(e as Error).message.slice(0, 160)}). Crie uma nova cobrança.` }, { status: 502 }); }
    }
  }

  const data =
    b.data.action === "RECEIVE" ? { status: "RECEIVED", paidAt: new Date(), outsideAt: p.status === "RECEIVED" ? p.outsideAt : new Date() } :
    b.data.action === "CANCEL" ? { status: "CANCELLED", paidAt: null, outsideAt: null } :
    { status: p.dueDate < new Date() ? "OVERDUE" : "PENDING", paidAt: null, outsideAt: null };
  await db.payment.update({ where: { id: p.id }, data });
  await syncTitleStatus(p.titleId);
  return NextResponse.json({ ok: true, note });
}
