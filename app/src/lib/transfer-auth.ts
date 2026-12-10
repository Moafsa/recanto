// Validação de saque do Asaas (webhook): antes de executar uma transferência pedida pela API, o Asaas pergunta se aprova.
// Regra máxima: só aprova um repasse de vendedor que ESTE sistema criou, conferindo identificação, valor e chave. Todo o resto é recusado.
import { db } from "./db";

export type Decision = { status: "APPROVED" } | { status: "REFUSED"; refuseReason: string };
const no = (refuseReason: string): Decision => ({ status: "REFUSED", refuseReason });
const norm = (k?: string | null) => { const s = (k ?? "").trim().toLowerCase(); return s.includes("@") || /[a-f]-|-[a-f]/.test(s) ? s : s.replace(/\D/g, "") || s; };

export async function decideTransfer(body: any): Promise<Decision> {
  if (body?.type !== "TRANSFER" || !body.transfer?.id) return no("Operação não reconhecida pelo sistema");
  const t = body.transfer as { id: string; value?: number; operationType?: string; bankAccount?: { pixAddressKey?: string | null } | null };
  if (t.operationType !== "PIX") return no("Só repasses por PIX são autorizados pelo sistema");
  const mp = await db.manualPix.findFirst({ where: { asaasId: String(t.id) } });
  if (mp) { // PIX avulso criado por um administrador neste sistema
    if (mp.status !== "AWAITING" && mp.status !== "PROCESSING") return no("PIX avulso não está aguardando pagamento");
    if (typeof t.value !== "number" || Math.round(t.value * 100) !== mp.amountCents) return no("Valor diferente do PIX avulso registrado");
    const k = t.bankAccount?.pixAddressKey;
    if (k && norm(k) !== norm(mp.pixKey)) return no("Chave PIX diferente da registrada");
    return { status: "APPROVED" };
  }
  const p = await db.payout.findFirst({ where: { asaasId: String(t.id) }, include: { commissions: { select: { amountCents: true, status: true } }, seller: { select: { pixKey: true } } } });
  if (!p) return no("Transferência não encontrada no sistema");
  if (p.status !== "AWAITING" && p.status !== "PROCESSING") return no("Repasse não está aguardando pagamento");
  if (typeof t.value !== "number" || Math.round(t.value * 100) !== p.amountCents) return no("Valor diferente do repasse registrado");
  const sum = p.commissions.filter((c) => c.status === "PAYING").reduce((a, c) => a + c.amountCents, 0);
  if (sum !== p.amountCents) return no("Comissões do repasse mudaram");
  if (norm(p.pixKey) !== norm(p.seller.pixKey)) return no("A chave PIX do vendedor mudou depois do repasse");
  const key = t.bankAccount?.pixAddressKey;
  if (key && norm(key) !== norm(p.pixKey)) return no("Chave PIX diferente da cadastrada");
  return { status: "APPROVED" };
}
