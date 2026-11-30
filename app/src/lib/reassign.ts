// Mover uma venda (diária ou grupo) para outro vendedor, levando junto a comissão que ainda não foi repassada.
import { db } from "./db";
import { audit } from "./notices";
import { accrueGroupCommission, commissionOf } from "./sellers";
import type { Who } from "./group-pay";

const MOVABLE = ["PENDING", "CANCELLED"];
const BLOCKED = "Há comissão desta venda já repassada (ou em repasse) ao vendedor atual: não dá para mover. Acerte a diferença por fora.";
type Result = { ok: true; message: string } | { ok: false; message: string };
type Move = { entryId: string; base: number; clientName: string };
type Seller = NonNullable<Awaited<ReturnType<typeof db.seller.findUnique>>>;

async function target(sellerId: string | null) {
  if (!sellerId) return { seller: null };
  const seller = await db.seller.findUnique({ where: { id: sellerId } });
  return seller?.active ? { seller } : null;
}
async function blocked(entryIds: string[]) {
  return !!(await db.commission.findFirst({ where: { entryId: { in: entryIds }, status: { notIn: MOVABLE } } }));
}
type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Comissão de um lançamento passa para `seller` (ou é cancelada sem vendedor). Se um repasse a pegou no meio, desfaz tudo. */
async function move(tx: Tx, m: Move, seller: Seller | null) {
  const had = await tx.commission.findUnique({ where: { entryId: m.entryId } });
  const c = seller ? commissionOf({ mode: seller.dailyMode, value: seller.dailyValue }, m.base) : null;
  if (had) {
    const r = await tx.commission.updateMany({ where: { id: had.id, status: { in: MOVABLE } }, data: seller && c && c.amountCents > 0 ? { sellerId: seller.id, amountCents: c.amountCents, rate: c.rate, baseCents: m.base, status: "PENDING" } : { status: "CANCELLED" } });
    if (!r.count) throw new Error(BLOCKED);
  } else if (seller && c && c.amountCents > 0) await tx.commission.create({ data: { sellerId: seller.id, kind: "DAILY", entryId: m.entryId, clientName: m.clientName, baseCents: m.base, amountCents: c.amountCents, rate: c.rate } });
}

/** Diária (ingresso da família): a venda e as diferenças de piscina pagas depois. */
export async function reassignPass(passId: string, sellerId: string | null, who: Who): Promise<Result> {
  const pass = await db.dayPass.findUnique({ where: { id: passId } });
  if (!pass) return { ok: false, message: "Diária não encontrada." };
  const t = await target(sellerId);
  if (!t) return { ok: false, message: "Vendedor não encontrado ou inativo." };
  const entries = await db.entry.findMany({ where: { passId, valueCents: { gt: 0 } } });
  if (await blocked(entries.map((e) => e.id))) return { ok: false, message: BLOCKED };
  try {
    await db.$transaction(async (tx) => {
      for (const e of entries) await move(tx, { entryId: e.id, base: e.valueCents!, clientName: pass.holderName }, t.seller);
      await tx.dayPass.update({ where: { id: passId }, data: { sellerId: t.seller?.id ?? null } });
    });
  } catch (e) { return { ok: false, message: e instanceof Error && e.message === BLOCKED ? BLOCKED : "Não foi possível mover agora." }; }
  await audit({ actorId: who.userId, channel: "VENDA", action: "DIARIA_VENDEDOR", detail: `${pass.date} ${pass.holderName} ${pass.totalCents}: ${pass.sellerId ?? "sem"} → ${t.seller?.name ?? "sem vendedor"} (${who.name})` });
  return { ok: true, message: t.seller ? `Diária de ${pass.holderName} agora é de ${t.seller.name}.` : `Diária de ${pass.holderName} ficou sem vendedor.` };
}

export async function reassignGroup(groupId: string, sellerId: string | null, who: Who): Promise<Result> {
  const g = await db.group.findUnique({ where: { id: groupId } });
  if (!g) return { ok: false, message: "Grupo não encontrado." };
  const t = await target(sellerId);
  if (!t) return { ok: false, message: "Vendedor não encontrado ou inativo." };
  const entries = await db.entry.findMany({ where: { groupId, valueCents: { gt: 0 } } }), key = `group:${g.id}`;
  if (await blocked([key, ...entries.map((e) => e.id)])) return { ok: false, message: BLOCKED };
  try {
    await db.$transaction(async (tx) => {
      for (const e of entries) await move(tx, { entryId: e.id, base: e.valueCents!, clientName: `Grupo ${g.name}` }, t.seller);
      // a comissão do próprio grupo é recalculada logo abaixo (sobre o que entrou, sem a rolha)
      const r = await tx.commission.updateMany({ where: { entryId: key, status: { in: MOVABLE } }, data: t.seller ? { sellerId: t.seller.id, status: "CANCELLED" } : { status: "CANCELLED" } });
      if (!r.count && (await tx.commission.findUnique({ where: { entryId: key } }))) throw new Error(BLOCKED);
      await tx.group.update({ where: { id: g.id }, data: { sellerId: t.seller?.id ?? null } });
    });
  } catch (e) { return { ok: false, message: e instanceof Error && e.message === BLOCKED ? BLOCKED : "Não foi possível mover agora." }; }
  if (g.status === "PAID" || g.status === "CLOSED") await accrueGroupCommission(g.id);
  await audit({ actorId: who.userId, channel: "VENDA", action: "GRUPO_VENDEDOR", detail: `${g.name}: ${g.sellerId ?? "sem"} → ${t.seller?.name ?? "sem vendedor"} (${who.name})` });
  return { ok: true, message: t.seller ? `Grupo ${g.name} agora é de ${t.seller.name}.` : `Grupo ${g.name} ficou sem vendedor.` };
}

export const activeSellers = () => db.seller.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
