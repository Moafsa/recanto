// Grupos de visitação: lista de pessoas, cálculo, fatura única no Asaas e link da lista (QR de cada integrante na portaria).
import { randomBytes } from "crypto";
import { db } from "./db";
import { brl } from "./park";
import { getPrices } from "./tickets";
import { unitPrice } from "./ticket-prices";
import { getConfig } from "./config";
import { normalizePhone } from "./phone";

export const MAX_GROUP = 300;

export async function newGroup(opts: { name: string; visitDate?: string | null; note?: string | null; sellerId?: string | null; createdById?: string | null; pool?: boolean }) {
  const prices = await getPrices(), pool = prices.split ? opts.pool !== false : true;
  return db.group.create({
    data: {
      token: randomBytes(9).toString("base64url"), name: opts.name.trim().slice(0, 80), visitDate: opts.visitDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.visitDate) ? opts.visitDate : null,
      note: opts.note?.trim().slice(0, 300) || null, sellerId: opts.sellerId ?? null, createdById: opts.createdById ?? null,
      pool, adultCents: unitPrice(prices, "ADULT", pool), childCents: unitPrice(prices, "CHILD", pool),
    },
  });
}

export type PersonIn = { nome: string; telefone?: string; tipo?: string };
const isChild = (t?: string) => /crian|child|menor|filh/i.test(t || "");

/** Acrescenta pessoas à lista (ignora duplicata exata nome+telefone). Só enquanto a fatura não foi paga. */
export async function addMembers(groupId: string, people: PersonIn[]) {
  const g = await db.group.findUnique({ where: { id: groupId }, include: { members: true } });
  if (!g) return { ok: false as const, message: "Grupo não encontrado." };
  if (g.status === "PAID" || g.status === "CANCELLED") return { ok: false as const, message: g.status === "PAID" ? "A fatura deste grupo já foi paga: não dá para mexer na lista (fale com o administrador)." : "Grupo cancelado." };
  const have = new Set(g.members.map((m) => `${m.name.toLowerCase()}|${m.phone ?? ""}`));
  const rows: { groupId: string; name: string; phone: string | null; kind: string }[] = [];
  for (const p of people) {
    const name = String(p.nome || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (name.length < 2) continue;
    const phone = p.telefone ? normalizePhone(p.telefone) : null;
    const key = `${name.toLowerCase()}|${phone ?? ""}`;
    if (have.has(key)) continue;
    have.add(key);
    rows.push({ groupId, name, phone, kind: isChild(p.tipo) ? "CHILD" : "ADULT" });
  }
  if (g.members.length + rows.length > MAX_GROUP) return { ok: false as const, message: `Limite de ${MAX_GROUP} pessoas por grupo.` };
  if (rows.length) {
    await db.groupMember.createMany({ data: rows });
    // a lista mudou depois da fatura: a fatura anterior não vale mais
    if (g.status === "INVOICED" && g.fixedCents == null) await db.group.update({ where: { id: groupId }, data: { status: "OPEN" } });
  }
  return { ok: true as const, added: rows.length, skipped: people.length - rows.length, invalidatedInvoice: g.status === "INVOICED" && g.fixedCents == null && rows.length > 0 };
}

export function totals(g: { adultCents: number; childCents: number; discountCents: number; fixedCents?: number | null; corkageCents?: number }, members: { kind: string }[]) {
  const adults = members.filter((m) => m.kind !== "CHILD").length, children = members.length - adults;
  const gross = adults * g.adultCents + children * g.childCents;
  // visitCents é a base da comissão; a rolha soma na fatura, mas não comissiona
  const visitCents = g.fixedCents ?? Math.max(0, gross - g.discountCents), corkageCents = g.corkageCents ?? 0;
  return { adults, children, grossCents: gross, visitCents, corkageCents, totalCents: visitCents + corkageCents };
}

export async function groupUrl(token: string) {
  return `${((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "")}/grupo/${token}`;
}

/** Resumo para a Pérola/telas. */
export async function describeGroup(id: string) {
  const g = await db.group.findUnique({ where: { id }, include: { members: { orderBy: { createdAt: "asc" } } } });
  if (!g) return null;
  const t = totals(g, g.members);
  return {
    id: g.id, nome: g.name, ingresso: g.pool ? "com piscina" : "somente parque (sem piscina)", dataVisita: g.visitDate, situacao: g.status, link: await groupUrl(g.token),
    adultos: t.adults, criancas: t.children, valorAdulto: brl(g.adultCents), valorCrianca: brl(g.childCents), desconto: g.discountCents && g.fixedCents == null ? brl(g.discountCents) : null, valorFechado: g.fixedCents != null ? brl(g.fixedCents) : null, taxaDeRolha: g.corkageCents ? brl(g.corkageCents) : null, total: brl(t.totalCents),
    fatura: g.invoiceUrl ? { link: g.invoiceUrl, valor: g.invoiceCents ? brl(g.invoiceCents) : null, paga: g.status === "PAID" } : null,
    pessoas: g.members.map((m, i) => ({ n: i + 1, id: m.id, nome: m.name, telefone: m.phone, tipo: m.kind === "CHILD" ? "criança" : "adulto", entrou: !!m.enteredAt })),
  };
}

/**
 * Muda o valor fechado e/ou a rolha. A fatura em aberto é CANCELADA no Asaas na hora, para ninguém pagar o valor antigo.
 * `fixedCents` null volta ao preço por pessoa; campos omitidos ficam como estão.
 */
export async function setGroupDeal(groupId: string, deal: { fixedCents?: number | null; corkage?: boolean }) {
  const g = await db.group.findUnique({ where: { id: groupId } });
  if (!g) return { ok: false as const, message: "Grupo não encontrado." };
  if (g.status === "PAID" || g.status === "CANCELLED") return { ok: false as const, message: g.status === "PAID" ? "Grupo já pago: não dá para mudar o valor." : "Grupo cancelado." };
  const fixedCents = deal.fixedCents === undefined ? g.fixedCents : deal.fixedCents;
  if (fixedCents !== null && (fixedCents < 500 || fixedCents > 10_000_000)) return { ok: false as const, message: "O valor fechado precisa ser de pelo menos R$ 5,00." };
  const corkageCents = deal.corkage === undefined ? g.corkageCents : deal.corkage ? g.corkageCents || (await getPrices()).corkage : 0;
  if (fixedCents === g.fixedCents && corkageCents === g.corkageCents) return { ok: true as const, changed: false, cancelledInvoice: false };
  if (g.asaasId) {
    const { deleteAsaasPayment } = await import("./asaas");
    const r = await deleteAsaasPayment(g.asaasId);
    if (!r.ok) return { ok: false as const, message: "Não consegui cancelar a fatura anterior no Asaas (talvez já tenha sido paga). Nada foi alterado." };
  }
  await db.group.update({ where: { id: g.id }, data: { fixedCents, corkageCents, asaasId: null, invoiceUrl: null, invoiceCents: null, status: "OPEN" } });
  return { ok: true as const, changed: true, cancelledInvoice: !!g.asaasId };
}
