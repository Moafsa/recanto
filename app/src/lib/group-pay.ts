// Conta do grupo: pagamentos parciais (link do Asaas ou balcão), saldo, quem está pago e encerramento.
import { randomBytes } from "crypto";
import { db } from "./db";
import { brl } from "./park";
import { chargeExtra, deleteAsaasPayment, type BillingType } from "./asaas";
import { totals } from "./groups";
import { accrueGroupCommission, cancelGroupCommission } from "./sellers";
import { audit } from "./notices";
import { COUNTER, METHOD, type CounterMethod } from "./pay-labels";

export type Who = { userId: string | null; name: string };
type Fail = { ok: false; message: string };
const fail = (message: string): Fail => ({ ok: false, message });
const sum = (l: { cents: number }[]) => l.reduce((s, p) => s + p.cents, 0);

const load = (id: string) => db.group.findUnique({ where: { id }, include: { members: { orderBy: { createdAt: "asc" } }, payments: { orderBy: { createdAt: "asc" } } } });
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

export function money(g: Loaded) {
  const t = totals(g, g.members), paid = g.payments.filter((p) => p.status === "PAID"), pending = g.payments.filter((p) => p.status === "PENDING");
  const paidCents = sum(paid), reserved = sum(pending.filter((p) => !p.full));
  // `available`: quanto ainda pode virar pagamento novo (a cobrança do saldo é substituível; os links de partes reservam o valor)
  return { ...t, paidCents, pendingCents: sum(pending), balanceCents: Math.max(0, t.totalCents - paidCents), availableCents: Math.max(0, t.totalCents - paidCents - reserved) };
}

/** Resumo para telas e Pérola. */
export async function account(id: string) {
  const g = await load(id);
  if (!g) return null;
  const m = money(g), byId = new Map(g.payments.map((p) => [p.id, p]));
  const seatCents = (kind: string) => (g.fixedCents != null ? Math.round(m.visitCents / Math.max(g.members.length, 1)) : kind === "CHILD" ? g.childCents : g.adultCents);
  return {
    sellerId: g.sellerId, id: g.id, name: g.name, status: g.status, visitDate: g.visitDate, closedNote: g.closedNote,
    totalCents: m.totalCents, corkageCents: m.corkageCents, paidCents: m.paidCents, pendingCents: m.pendingCents, balanceCents: m.balanceCents, availableCents: m.availableCents,
    members: g.members.map((x) => {
      const p = x.paymentId ? byId.get(x.paymentId) : undefined;
      const state = g.status === "PAID" || p?.status === "PAID" ? ("paid" as const) : p?.status === "PENDING" ? ("pending" as const) : ("open" as const);
      return { id: x.id, name: x.name, kind: x.kind, seatCents: seatCents(x.kind), state };
    }),
    payments: g.payments.map((p) => ({ id: p.id, cents: p.cents, method: p.method, methodLabel: METHOD[p.method] ?? p.method, payer: p.payerName, status: p.status, full: p.full, url: p.status === "PENDING" ? p.invoiceUrl : null, chargedCents: p.chargedCents, by: p.recordedName, at: (p.paidAt ?? p.createdAt).toISOString(), people: g.members.filter((x) => x.paymentId === p.id).map((x) => x.name) })),
  };
}
export type Account = NonNullable<Awaited<ReturnType<typeof account>>>;

async function release(paymentId: string, status: "CANCELLED" | "REVERSED", byId?: string | null) {
  await db.groupPayment.update({ where: { id: paymentId }, data: { status, cancelledById: byId ?? null, cancelledAt: new Date() } });
  await db.groupMember.updateMany({ where: { paymentId }, data: { paymentId: null } });
}

/** Cancela um link em aberto no Asaas e no sistema. Se o Asaas recusar (pode ter sido pago), nada muda. */
async function dropLink(p: { id: string; asaasId: string | null }, byId?: string | null) {
  if (p.asaasId && !(await deleteAsaasPayment(p.asaasId)).ok) return false;
  await release(p.id, "CANCELLED", byId);
  return true;
}
const STUCK = "Não consegui cancelar no Asaas a cobrança em aberto (talvez ela tenha acabado de ser paga). Nada foi alterado; confira em instantes.";

/** Cancela a cobrança do saldo antes de mexer em valores ou receber uma parte. */
export async function dropFullInvoice(groupId: string) {
  for (const p of await db.groupPayment.findMany({ where: { groupId, status: "PENDING", full: true, asaasId: { not: null } } })) if (!(await dropLink(p))) return false;
  return true;
}

/**
 * Recalcula a situação do grupo depois de qualquer mudança: cancela cobranças que passaram a cobrar a mais ou o valor errado,
 * define a situação e acerta a comissão (só quando quitado ou encerrado pelo administrador).
 */
export async function refreshGroup(groupId: string) {
  let g = await load(groupId);
  if (!g || g.status === "CANCELLED") return;
  let m = money(g);
  let room = m.balanceCents;
  const pending = g.payments.filter((p) => p.status === "PENDING" && p.asaasId); // sem asaasId = sendo criada agora
  for (const p of pending.filter((x) => !x.full)) { if (p.cents <= room) room -= p.cents; else await dropLink(p); }
  for (const p of pending.filter((x) => x.full)) { if (p.cents !== room) await dropLink(p); }
  g = (await load(groupId))!; m = money(g);
  const settled = m.totalCents > 0 && m.paidCents >= m.totalCents;
  const open = g.payments.filter((p) => p.status === "PENDING");
  const status = settled ? "PAID" : g.status === "CLOSED" ? "CLOSED" : open.length ? "INVOICED" : "OPEN";
  const full = open.find((p) => p.full && p.invoiceUrl);
  await db.group.update({ where: { id: g.id }, data: { status, paidAt: settled ? g.paidAt ?? new Date() : null, invoiceUrl: full?.invoiceUrl ?? null, invoiceCents: full?.chargedCents ?? null, billing: full?.billing ?? null } });
  if (status === "PAID" || status === "CLOSED") await accrueGroupCommission(g.id);
  else await cancelGroupCommission(g.id);
}

type Base = { groupId: string; cents: number; payerName: string; memberIds?: string[] };

/** Reserva o valor com trava por grupo: dois lançamentos ao mesmo tempo nunca passam do saldo. */
async function reserve(i: Base, data: { method: string; status: string; full?: boolean; billing?: string; who: Who }) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${i.groupId}))`;
    const g = await tx.group.findUnique({ where: { id: i.groupId }, include: { members: { orderBy: { createdAt: "asc" } }, payments: true } });
    if (!g) return fail("Grupo não encontrado.");
    if (g.status === "CANCELLED" || g.status === "PAID") return fail(g.status === "PAID" ? "Este grupo já está quitado." : "Grupo cancelado.");
    const m = money(g);
    if (!Number.isInteger(i.cents) || i.cents < 1) return fail("Informe o valor.");
    if (i.cents > m.availableCents) return fail(`O valor passa do que falta: dá para receber até ${brl(m.availableCents)}${m.balanceCents > m.availableCents ? " (há links de partes em aberto reservando o restante; cancele um deles se for o caso)" : ""}.`);
    const ids = [...new Set(i.memberIds ?? [])];
    const chosen = g.members.filter((x) => ids.includes(x.id));
    if (chosen.length !== ids.length) return fail("Alguma pessoa escolhida não está mais na lista.");
    const taken = chosen.find((x) => x.paymentId);
    if (taken) return fail(`${taken.name} já tem pagamento ou link lançado.`);
    const p = await tx.groupPayment.create({ data: { groupId: g.id, cents: i.cents, method: data.method, status: data.status, full: !!data.full, billing: data.billing, payerName: i.payerName.slice(0, 80), recordedById: data.who.userId, recordedName: data.who.name.slice(0, 80), paidAt: data.status === "PAID" ? new Date() : null } });
    if (ids.length) await tx.groupMember.updateMany({ where: { id: { in: ids } }, data: { paymentId: p.id } });
    return { ok: true as const, payment: p, group: g };
  });
}

/** Pagamento recebido no parque (dinheiro, maquininha ou PIX direto). O sistema não conversa com a maquininha: quem lança confere. */
export async function recordCounter(i: Base & { method: CounterMethod }, who: Who) {
  if (!COUNTER.includes(i.method)) return fail("Forma de pagamento inválida.");
  if (i.payerName.trim().length < 2) return fail("Informe quem está pagando.");
  const same = await db.groupPayment.findFirst({ where: { groupId: i.groupId, cents: i.cents, method: i.method, payerName: i.payerName.trim().slice(0, 80), status: "PAID", createdAt: { gte: new Date(Date.now() - 60_000) } } });
  if (same) return fail("Um lançamento igual foi feito há menos de 1 minuto. Se for outro pagamento mesmo, aguarde um instante e lance de novo.");
  if (!(await dropFullInvoice(i.groupId))) return fail(STUCK);
  const r = await reserve({ ...i, payerName: i.payerName.trim() }, { method: i.method, status: "PAID", who });
  if (!r.ok) return r;
  await audit({ actorId: who.userId, channel: "GRUPO", action: "GRUPO_RECEBIDO_BALCAO", detail: `${r.group.name} ${i.cents} ${i.method} de ${i.payerName} por ${who.name}` });
  await refreshGroup(i.groupId);
  return { ok: true as const, account: (await account(i.groupId))! };
}

/** Link do Asaas para uma parte (ou para o saldo inteiro, com `full`). */
export async function createLink(i: { groupId: string; cents?: number; payerName: string; cpfCnpj: string; billing: BillingType; memberIds?: string[]; full?: boolean }, who: Who) {
  const g = await load(i.groupId);
  if (!g) return fail("Grupo não encontrado.");
  const m = money(g);
  const cents = i.full ? m.availableCents : i.cents ?? 0;
  if (i.full) {
    if (m.visitCents < 100) return fail("O grupo ainda não tem pessoas (ou o total é zero).");
    const same = g.payments.find((p) => p.status === "PENDING" && p.full && p.cents === cents && p.billing === i.billing && p.invoiceUrl);
    if (same) return { ok: true as const, url: same.invoiceUrl!, grossCents: same.chargedCents ?? cents, feeCents: (same.chargedCents ?? cents) - cents, reused: true };
  }
  if (cents < 500) return fail("O Asaas só gera cobrança a partir de R$ 5,00.");
  if (!(await dropFullInvoice(i.groupId))) return fail(STUCK);
  const r = await reserve({ ...i, cents }, { method: "LINK", status: "PENDING", full: i.full, billing: i.billing, who });
  if (!r.ok) return r;
  try {
    const c = await chargeExtra({
      name: i.payerName, cpfCnpj: i.cpfCnpj, netCents: cents, billing: i.billing, ref: `GRUPO:${g.id}:${randomBytes(4).toString("hex")}`,
      description: `Visita do grupo "${g.name}"${g.visitDate ? ` em ${g.visitDate.split("-").reverse().join("/")}` : ""}${i.full ? `: ${g.members.length ? `${g.members.length} pessoa(s)` : "valor fechado"}${m.corkageCents ? ` (inclui taxa de rolha ${brl(m.corkageCents)})` : ""}` : ": pagamento de uma parte"}`,
    });
    await db.groupPayment.update({ where: { id: r.payment.id }, data: { asaasId: c.id, invoiceUrl: c.url, chargedCents: c.grossCents } });
    await refreshGroup(g.id);
    return { ok: true as const, url: c.url, grossCents: c.grossCents, feeCents: c.feeCents, reused: false };
  } catch (e) {
    await db.groupMember.updateMany({ where: { paymentId: r.payment.id }, data: { paymentId: null } });
    await db.groupPayment.delete({ where: { id: r.payment.id } });
    console.error("[grupo-link]", e instanceof Error ? e.message : e);
    return fail("Não consegui gerar a cobrança no Asaas. Confira o CPF/CNPJ e tente de novo.");
  }
}

export async function cancelLink(paymentId: string, who: Who) {
  const p = await db.groupPayment.findUnique({ where: { id: paymentId } });
  if (!p || p.status !== "PENDING") return fail("Esse link não está em aberto.");
  if (!(await dropLink(p, who.userId))) return fail(STUCK);
  await audit({ actorId: who.userId, channel: "GRUPO", action: "GRUPO_LINK_CANCELADO", detail: `${p.groupId} ${p.cents} ${p.payerName} por ${who.name}` });
  await refreshGroup(p.groupId);
  return { ok: true as const, account: (await account(p.groupId))! };
}

/** Estorno de lançamento do balcão (só administrador; pagamento do Asaas é estornado no painel do Asaas). */
export async function reverseCounter(paymentId: string, who: Who) {
  const p = await db.groupPayment.findUnique({ where: { id: paymentId } });
  if (!p || p.status !== "PAID" || p.method === "LINK") return fail("Só dá para estornar aqui um pagamento lançado no balcão.");
  await release(p.id, "REVERSED", who.userId);
  await audit({ actorId: who.userId, channel: "GRUPO", action: "GRUPO_ESTORNO_BALCAO", detail: `${p.groupId} ${p.cents} ${p.method} de ${p.payerName} (lançado por ${p.recordedName}) estornado por ${who.name}` });
  await refreshGroup(p.groupId);
  return { ok: true as const, account: (await account(p.groupId))! };
}

/** Encerra o grupo que não vai pagar o resto: comissão só sobre o que entrou. */
export async function closeShort(groupId: string, reason: string, who: Who) {
  const g = await load(groupId);
  if (!g || !["OPEN", "INVOICED"].includes(g.status)) return fail("Este grupo não está em aberto.");
  const m = money(g);
  if (m.paidCents <= 0) return fail("Nada foi recebido: neste caso, cancele o grupo.");
  if (reason.trim().length < 4) return fail("Informe o motivo.");
  for (const p of g.payments.filter((x) => x.status === "PENDING")) if (!(await dropLink(p, who.userId))) return fail(STUCK);
  await db.group.update({ where: { id: g.id }, data: { status: "CLOSED", closedAt: new Date(), closedNote: `${reason.trim().slice(0, 200)} (${who.name})` } });
  await audit({ actorId: who.userId, channel: "GRUPO", action: "GRUPO_ENCERRADO_PARCIAL", detail: `${g.name}: recebido ${m.paidCents} de ${m.totalCents}. ${reason.trim()} (${who.name})` });
  await refreshGroup(g.id);
  return { ok: true as const, account: (await account(g.id))! };
}

export async function reopenGroup(groupId: string, who: Who) {
  const g = await db.group.findUnique({ where: { id: groupId } });
  if (!g || g.status !== "CLOSED") return fail("Só um grupo encerrado pode ser reaberto.");
  const c = await db.commission.findUnique({ where: { entryId: `group:${g.id}` } });
  if (c && (c.status === "PAID" || c.status === "PAYING")) return fail("A comissão deste grupo já foi repassada ao vendedor: não dá para reabrir. Cobre o restante em uma fatura avulsa.");
  await db.group.update({ where: { id: g.id }, data: { status: "OPEN", closedAt: null, closedNote: null } });
  await audit({ actorId: who.userId, channel: "GRUPO", action: "GRUPO_REABERTO", detail: `${g.name} por ${who.name}` });
  await refreshGroup(g.id);
  return { ok: true as const, account: (await account(g.id))! };
}

/** Cancela o grupo inteiro (só quando nada foi recebido). */
export async function cancelGroup(groupId: string) {
  const g = await load(groupId);
  if (!g) return fail("Grupo não encontrado.");
  if (money(g).paidCents > 0) return fail("Este grupo já tem pagamento: estorne os lançamentos antes, ou use “Encerrar com o valor recebido”.");
  for (const p of g.payments.filter((x) => x.status === "PENDING")) if (!(await dropLink(p))) return fail(STUCK);
  await db.group.update({ where: { id: g.id }, data: { status: "CANCELLED", invoiceUrl: null, invoiceCents: null } });
  return { ok: true as const };
}

/** Webhook do Asaas para os links de grupo. Dinheiro que entrou conta mesmo que o link tenha sido cancelado no meio do caminho. */
export async function applyGroupWebhook(event: string, payment: { id: string; paymentDate?: string }) {
  const p = await db.groupPayment.findUnique({ where: { asaasId: payment.id } });
  if (!p) return;
  if (event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") {
    if (p.status !== "PAID") await db.groupPayment.update({ where: { id: p.id }, data: { status: "PAID", paidAt: new Date(payment.paymentDate || Date.now()), cancelledAt: null } });
  } else if (event === "PAYMENT_REFUNDED" || (event === "PAYMENT_DELETED" && p.status === "PENDING")) await release(p.id, "CANCELLED");
  else return;
  await refreshGroup(p.groupId);
}

/** Aviso da portaria e da piscina: a pessoa lida está paga? quanto falta no grupo? */
export async function memberNote(groupId: string, memberId: string) {
  const a = await account(groupId);
  if (!a || a.status === "PAID" || a.status === "CANCELLED") return null;
  const covered = a.members.find((x) => x.id === memberId)?.state === "paid";
  const rest = a.status === "CLOSED" ? "grupo encerrado com pagamento parcial" : `saldo do grupo: ${brl(a.balanceCents)}`;
  return covered ? `Pagamento desta pessoa confirmado · ${rest}` : `Não consta pagamento desta pessoa · ${rest}`;
}

/** Grupos com saldo em aberto (para a portaria receber). `overdue` = visita já passou (ou, sem data, parcial há mais de 7 dias). */
export async function openGroups(today: string) {
  const gs = await db.group.findMany({ where: { status: { in: ["OPEN", "INVOICED"] } }, include: { members: { orderBy: { createdAt: "asc" } }, payments: true }, orderBy: [{ visitDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }], take: 200 });
  return gs.map((g) => { const m = money(g); return { id: g.id, name: g.name, visitDate: g.visitDate, people: g.members.length, totalCents: m.totalCents, paidCents: m.paidCents, balanceCents: m.balanceCents, overdue: g.visitDate ? g.visitDate < today : m.paidCents > 0 && Date.now() - g.createdAt.getTime() > 7 * 86400000 }; }).filter((g) => g.balanceCents > 0);
}
