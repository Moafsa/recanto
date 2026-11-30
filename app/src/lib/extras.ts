// Faturas avulsas (valor livre) e relatório das taxas de rolha.
import { randomBytes } from "crypto";
import { db } from "./db";
import { brl } from "./park";
import { brtDate, dayRange } from "./time";
import { normalizePhone, phoneVariants } from "./phone";
import { chargeExtra, deleteAsaasPayment, type BillingType } from "./asaas";
import { getPrices } from "./tickets";
import { accrueExtraCommission, cancelExtraCommission, commissionOf } from "./sellers";
import { sendText } from "./conextbot";

export type ExtraInput = { name: string; cpfCnpj: string; phone?: string | null; description: string; valueCents: number; corkage: boolean; date?: string | null; billing: BillingType; sellerId: string | null; createdById: string | null };

export async function createExtra(i: ExtraInput) {
  const corkageCents = i.corkage ? (await getPrices()).corkage : 0;
  const description = (i.description.trim() || (i.corkage ? "Taxa de rolha" : "")).slice(0, 200);
  const net = i.valueCents + corkageCents;
  if (!description) return { ok: false as const, message: "Informe o que está sendo cobrado." };
  if (i.valueCents < 0 || i.valueCents > 10_000_000 || net < 500) return { ok: false as const, message: "O valor da fatura precisa ser de pelo menos R$ 5,00." };
  const phone = i.phone ? normalizePhone(i.phone) : null;
  const date = i.date && /^\d{4}-\d{2}-\d{2}$/.test(i.date) ? i.date : brtDate();
  // pedido repetido (mesma pessoa, texto, valor e data em aberto nas últimas 24 h) devolve a mesma fatura, sem cobrar em dobro
  const same = await db.extraInvoice.findFirst({ where: { createdById: i.createdById, sellerId: i.sellerId, name: i.name, description, valueCents: i.valueCents, corkageCents, date, billing: i.billing, status: "OPEN", createdAt: { gte: new Date(Date.now() - 86400000) } } });
  if (same) return { ok: true as const, reused: true, invoice: same, commissionCents: await estimate(same.sellerId, same.valueCents) };
  const ref = randomBytes(8).toString("hex");
  const full = corkageCents && i.valueCents ? `${description} (${brl(i.valueCents)}) + taxa de rolha (${brl(corkageCents)})` : description;
  const c = await chargeExtra({ name: i.name, cpfCnpj: i.cpfCnpj, phone, netCents: net, description: full, billing: i.billing, ref: `EXTRA:${ref}` });
  const invoice = await db.extraInvoice.create({ data: { sellerId: i.sellerId, createdById: i.createdById, name: i.name.slice(0, 80), phone, description, valueCents: i.valueCents, corkageCents, date, billing: i.billing, asaasId: c.id, invoiceUrl: c.url, invoiceCents: c.grossCents } });
  return { ok: true as const, reused: false, invoice, commissionCents: await estimate(i.sellerId, i.valueCents) };
}

async function estimate(sellerId: string | null, base: number) {
  const s = sellerId ? await db.seller.findUnique({ where: { id: sellerId } }) : null;
  return s && base > 0 ? Math.min(commissionOf({ mode: s.dailyMode, value: s.dailyValue }, base).amountCents, base) : 0;
}

/** Vendedor já vinculado a este telefone (cadastro ou lead). */
export async function sellerOfPhone(phone: string | null | undefined) {
  const p = phone ? normalizePhone(phone) : null;
  if (!p) return null;
  const v = phoneVariants(p);
  return (await db.user.findFirst({ where: { phone: { in: v }, sellerId: { not: null } }, select: { sellerId: true } }))?.sellerId
    ?? (await db.lead.findFirst({ where: { phone: { in: v }, sellerId: { not: null } }, select: { sellerId: true } }))?.sellerId ?? null;
}

export async function cancelExtra(id: string) {
  const x = await db.extraInvoice.findUnique({ where: { id } });
  if (!x) return { ok: false as const, message: "Fatura não encontrada." };
  if (x.status !== "OPEN") return { ok: false as const, message: x.status === "PAID" ? "Fatura já paga: não dá para cancelar (estorno é pelo painel do Asaas)." : "Fatura já cancelada." };
  const r = await deleteAsaasPayment(x.asaasId);
  if (!r.ok) return { ok: false as const, message: "Não consegui cancelar no Asaas. Nada foi alterado." };
  await db.extraInvoice.update({ where: { id }, data: { status: "CANCELLED" } });
  return { ok: true as const };
}

/** Webhook do Asaas para faturas avulsas. */
export async function applyExtraWebhook(event: string, payment: { id: string; paymentDate?: string }) {
  const x = await db.extraInvoice.findUnique({ where: { asaasId: payment.id } });
  if (!x) return;
  if (event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") {
    const r = await db.extraInvoice.updateMany({ where: { id: x.id, status: { not: "PAID" } }, data: { status: "PAID", paidAt: new Date(payment.paymentDate || Date.now()) } });
    await accrueExtraCommission(x.id);
    if (r.count) await notifyPaid(x).catch((e) => console.error("[avulsa-aviso]", e instanceof Error ? e.message : e));
  } else if (event === "PAYMENT_REFUNDED" || event === "PAYMENT_DELETED") {
    await db.extraInvoice.update({ where: { id: x.id }, data: { status: "CANCELLED", paidAt: null } });
    await cancelExtraCommission(x.id);
  }
}

/** Avisa quem criou. O WhatsApp só entrega se a pessoa falou com o número do parque nas últimas 24 h. */
async function notifyPaid(x: { createdById: string | null; sellerId: string | null; name: string; description: string; invoiceCents: number }) {
  const creator = x.createdById ? await db.user.findUnique({ where: { id: x.createdById }, select: { phone: true } }) : null;
  const seller = x.sellerId ? await db.seller.findUnique({ where: { id: x.sellerId }, select: { phone: true } }) : null;
  const to = normalizePhone(creator?.phone || seller?.phone || "");
  if (to) await sendText(to, `✅ Fatura paga: ${x.name} · ${x.description} · ${brl(x.invoiceCents)}`);
}

export type CorkageRow = { id: string; source: "PORTARIA" | "GRUPO" | "AVULSA"; name: string; cents: number; paid: boolean; how: string; at: Date };

/**
 * Taxas de rolha de um dia: as recebidas na portaria nesse dia e as de grupos/faturas avulsas referentes a ele
 * (grupo sem data de visita conta no dia do pagamento, ou da criação).
 */
export async function corkageReport(date = brtDate()) {
  const { start, end } = dayRange(date), day = { gte: start, lt: end };
  const [gate, groups, extras] = await Promise.all([
    db.corkageFee.findMany({ where: { date } }),
    db.group.findMany({ include: { payments: { where: { status: "PAID" } } }, where: { corkageCents: { gt: 0 }, status: { not: "CANCELLED" }, OR: [{ visitDate: date }, { visitDate: null, paidAt: day }, { visitDate: null, paidAt: null, createdAt: day }] } }),
    db.extraInvoice.findMany({ where: { corkageCents: { gt: 0 }, status: { not: "CANCELLED" }, date } }),
  ]);
  const rows: CorkageRow[] = [
    ...gate.map((g) => ({ id: g.id, source: "PORTARIA" as const, name: g.name, cents: g.cents, paid: true, how: g.payment, at: g.createdAt })),
    ...groups.map((g) => ({ id: g.id, source: "GRUPO" as const, name: g.name, cents: g.corkageCents, paid: g.status === "PAID" || g.payments.reduce((s, p) => s + p.cents, 0) >= g.corkageCents, how: g.payments[0]?.method ?? "sem pagamento", // a rolha é a primeira parte quitada
       at: g.paidAt ?? g.createdAt })),
    ...extras.map((x) => ({ id: x.id, source: "AVULSA" as const, name: x.name, cents: x.corkageCents, paid: x.status === "PAID", how: x.billing, at: x.paidAt ?? x.createdAt })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const sum = (l: CorkageRow[]) => l.reduce((s, r) => s + r.cents, 0);
  return { date, rows, count: rows.length, receivedCents: sum(rows.filter((r) => r.paid)), pendingCents: sum(rows.filter((r) => !r.paid)) };
}
