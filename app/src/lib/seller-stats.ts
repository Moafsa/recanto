// Números de desempenho dos vendedores (painel do administrador). Funil = situação ATUAL dos leads; vendas = comissões geradas no período.
import { db } from "./db";
import { brtDate } from "./time";

export const PERIODS: [string, string][] = [["mes", "Este mês"], ["7", "7 dias"], ["30", "30 dias"], ["tudo", "Tudo"]];
export const STAGES: [string, string][] = [["NEW", "Novos"], ["CONTACTED", "Em contato"], ["NEGOTIATING", "Negociando"], ["WON", "Fechados"], ["LOST", "Perdidos"]];

export function periodStart(p: string): Date | null {
  if (p === "7") return new Date(Date.now() - 7 * 86400000);
  if (p === "30") return new Date(Date.now() - 30 * 86400000);
  if (p === "tudo") return null;
  return new Date(`${brtDate().slice(0, 8)}01T00:00:00-03:00`); // mês corrente em Brasília
}

export type SellerStat = {
  leads: number; byStage: Record<string, number>; clients: number;
  titles: number; titlesBase: number; renewals: number; renewalsBase: number; dailies: number; dailiesBase: number; extras: number; extrasBase: number; commission: number; pending: number; paid: number;
};
const blank = (): SellerStat => ({ leads: 0, byStage: {}, clients: 0, titles: 0, titlesBase: 0, renewals: 0, renewalsBase: 0, dailies: 0, dailiesBase: 0, extras: 0, extrasBase: 0, commission: 0, pending: 0, paid: 0 });

/** Estatísticas por vendedor (todos, ou só `onlyId`). */
export async function sellerStats(start: Date | null, onlyId?: string) {
  const sel = onlyId ? { sellerId: onlyId } : { sellerId: { not: null } };
  const [stages, clients, comm, all] = await Promise.all([
    db.lead.groupBy({ by: ["sellerId", "status"], where: sel, _count: true }),
    db.user.groupBy({ by: ["sellerId"], where: sel, _count: true }),
    db.commission.groupBy({ by: ["sellerId", "kind"], where: { ...(onlyId ? { sellerId: onlyId } : {}), status: { not: "CANCELLED" }, ...(start ? { createdAt: { gte: start } } : {}) }, _count: true, _sum: { baseCents: true, amountCents: true } }),
    db.commission.groupBy({ by: ["sellerId", "status"], where: onlyId ? { sellerId: onlyId } : {}, _sum: { amountCents: true } }),
  ]);
  const out = new Map<string, SellerStat>();
  const get = (id: string) => { let s = out.get(id); if (!s) { s = blank(); out.set(id, s); } return s; };
  for (const r of stages) { if (!r.sellerId) continue; const s = get(r.sellerId); s.byStage[r.status] = r._count; s.leads += r._count; }
  for (const r of clients) if (r.sellerId) get(r.sellerId).clients = r._count;
  for (const r of comm) {
    const s = get(r.sellerId), n = r._count, base = r._sum.baseCents ?? 0, amt = r._sum.amountCents ?? 0;
    if (r.kind === "TITLE") { s.titles += n; s.titlesBase += base; } else if (r.kind === "RENEWAL") { s.renewals += n; s.renewalsBase += base; } else if (r.kind === "EXTRA") { s.extras += n; s.extrasBase += base; } else { s.dailies += n; s.dailiesBase += base; }
    s.commission += amt;
  }
  for (const r of all) { const s = get(r.sellerId), a = r._sum.amountCents ?? 0; if (r.status === "PENDING" || r.status === "PAYING") s.pending += a; else if (r.status === "PAID") s.paid += a; }
  return out;
}
export const emptyStat = blank;
