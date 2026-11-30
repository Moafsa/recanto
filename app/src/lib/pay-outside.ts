// "Marcar como pago por fora": registra um repasse feito sem o sistema (nada é enviado).
import { randomBytes } from "crypto";
import { db } from "./db";
import { audit } from "./notices";
import { brl } from "./park";
import { brtDate } from "./time";

type Who = { userId: string; name: string };
const STALE = "As comissões mudaram (talvez um repasse esteja em andamento). Atualize a página e confira.";

export async function payOutside(i: { sellerId: string; commissionIds: string[]; totalCents: number; date: string; note: string }, who: Who) {
  const ids = [...new Set(i.commissionIds)];
  if (!ids.length) return { ok: false as const, message: "Escolha o que foi pago." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.date) || Number.isNaN(Date.parse(i.date)) || i.date > brtDate()) return { ok: false as const, message: "Informe a data do pagamento (não pode ser futura)." };
  const note = i.note.trim().slice(0, 200);
  if (note.length < 4) return { ok: false as const, message: "Escreva uma observação (ex.: PIX pelo banco, comprovante nº...)." };
  const seller = await db.seller.findUnique({ where: { id: i.sellerId } });
  if (!seller) return { ok: false as const, message: "Conta não encontrada." };
  try {
    await db.$transaction(async (tx) => {
      const rows = await tx.commission.findMany({ where: { id: { in: ids }, sellerId: seller.id, status: "PENDING" } });
      const total = rows.reduce((s, c) => s + c.amountCents, 0);
      if (rows.length !== ids.length || total !== i.totalCents) throw new Error(STALE);
      const p = await tx.payout.create({ data: { id: `manual_${randomBytes(12).toString("hex")}`, sellerId: seller.id, amountCents: total, status: "SENT", manual: true, paidAt: new Date(`${i.date}T12:00:00-03:00`), error: `Pago por fora: ${note} (registrado por ${who.name})` } });
      // condicional: se um repasse reservou alguma no meio do caminho, nada é gravado
      const r = await tx.commission.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "PAID", payoutId: p.id } });
      if (r.count !== ids.length) throw new Error(STALE);
    });
  } catch (e) { return { ok: false as const, message: e instanceof Error && e.message === STALE ? STALE : "Não foi possível registrar agora." }; }
  await audit({ actorId: who.userId, channel: "ADMIN", action: "REPASSE_PAGO_POR_FORA", detail: `${seller.name}: ${brl(i.totalCents)} (${ids.length} item(ns)) em ${i.date}. ${note} (${who.name})` });
  return { ok: true as const, message: `${brl(i.totalCents)} marcados como pagos por fora. Nada foi enviado pelo sistema.` };
}

/** Desfaz um registro "por fora" feito por engano: os itens voltam para "a pagar". */
export async function undoOutside(payoutId: string, who: Who) {
  const p = await db.payout.findUnique({ where: { id: payoutId }, include: { seller: { select: { name: true } } } });
  if (!p || !p.manual || p.status !== "SENT") return { ok: false as const, message: "Só dá para desfazer um pagamento registrado por fora." };
  await db.$transaction([
    db.commission.updateMany({ where: { payoutId: p.id, status: "PAID" }, data: { status: "PENDING", payoutId: null } }),
    db.payout.update({ where: { id: p.id }, data: { status: "FAILED", error: `Registro por fora desfeito por ${who.name} (voltou para a pagar)` } }),
  ]);
  await audit({ actorId: who.userId, channel: "ADMIN", action: "REPASSE_POR_FORA_DESFEITO", detail: `${p.seller.name}: ${brl(p.amountCents)} (${who.name})` });
  return { ok: true as const, message: "Registro desfeito: os valores voltaram para a pagar." };
}
