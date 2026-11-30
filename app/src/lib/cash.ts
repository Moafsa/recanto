// Caixa do dia: tudo o que foi lançado como recebido no parque, por forma de pagamento e por quem recebeu.
import { db } from "./db";
import { brtDate, dayRange } from "./time";
import { METHOD } from "./pay-labels";

export type CashRow = { at: Date; source: string; who: string; method: string; cents: number; by: string };

export async function cashReport(date = brtDate()) {
  const { start, end } = dayRange(date), day = { gte: start, lt: end };
  const [passes, upgrades, fees, groupPays] = await Promise.all([
    db.dayPass.findMany({ where: { createdAt: day } }),
    db.entry.findMany({ where: { kind: "UPGRADE", at: day } }),
    db.corkageFee.findMany({ where: { date } }),
    db.groupPayment.findMany({ where: { status: "PAID", method: { not: "LINK" }, paidAt: day }, include: { group: { select: { name: true } } } }),
  ]);
  const staffIds = [...passes.map((p) => p.staffId), ...upgrades.map((e) => e.staffId), ...fees.map((f) => f.staffId)].filter(Boolean) as string[];
  const names = new Map((await db.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const by = (id: string | null) => (id && names.get(id)) || "—";
  const rows: CashRow[] = [
    ...passes.map((p) => ({ at: p.createdAt, source: "Ingresso", who: p.holderName, method: METHOD[p.payment] ?? p.payment, cents: p.totalCents, by: by(p.staffId) })),
    // a forma de pagamento da diferença é a primeira palavra do registro ("PIX R$ 55,00")
    ...upgrades.map((e) => ({ at: e.at, source: "Diferença da piscina", who: e.personName, method: METHOD[(e.reason ?? "").split(" ")[0]] ?? "—", cents: e.valueCents ?? 0, by: by(e.staffId) })),
    ...fees.map((f) => ({ at: f.createdAt, source: "Taxa de rolha", who: f.name, method: METHOD[f.payment] ?? f.payment, cents: f.cents, by: by(f.staffId) })),
    ...groupPays.map((p) => ({ at: p.paidAt!, source: `Grupo ${p.group.name}`, who: p.payerName, method: METHOD[p.method] ?? p.method, cents: p.cents, by: p.recordedName })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const group = (key: "method" | "by") => Object.entries(rows.reduce<Record<string, number>>((m, r) => ((m[r[key]] = (m[r[key]] ?? 0) + r.cents), m), {})).sort((a, b) => b[1] - a[1]);
  return { date, rows, totalCents: rows.reduce((s, r) => s + r.cents, 0), byMethod: group("method"), byPerson: group("by") };
}
