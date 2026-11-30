// Ingressos avulsos: tabela de preços (editável no painel), ingresso da família (um QR) e conferência da piscina.
import { db } from "./db";
import { PARK } from "./park";
import { getConfig } from "./config";
import { brtDate } from "./time";
import { familyOf, makeToken, parseToken } from "./portaria";
import { DEFAULT_PRICES, unitPrice, type Kind, type Pay, type TicketPrices } from "./ticket-prices";

const KEY = "tickets:prices";
export async function getPrices(): Promise<TicketPrices> {
  const row = await db.setting.findUnique({ where: { key: KEY } }).catch(() => null);
  try { return { ...DEFAULT_PRICES, ...(row ? JSON.parse(row.value) : {}) }; } catch { return DEFAULT_PRICES; }
}
export async function savePrices(p: TicketPrices) {
  const value = JSON.stringify(p);
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
}

/** Link que vai no QR do ingresso: abre a página pública do próprio visitante. */
export async function passUrl(passId: string) {
  return `${((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "")}/ingresso/${makeToken("P", passId)}`;
}

export type PoolPerson = {
  id: string; name: string; detail: string; pool: boolean; reason: string | null; poolAt: string | null;
  upgrade: Record<Pay, number> | null; // diferença a pagar (centavos) por forma de pagamento
  photo: { kind: "USER" | "DEPENDENT"; id: string; v: number } | null;
};
export type PoolView = { token: string; kind: "PASS" | "MEMBER" | "GROUP"; title: string; subtitle: string; blocked: string | null; warnings: string[]; focusId: string | null; people: PoolPerson[] };

const hm = (d: Date) => d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const dm = (iso: string) => iso.split("-").reverse().join("/");
const today = () => brtDate(new Date());
const todayOnly = (d: Date | null) => (d && brtDate(d) === today() ? d : null);
const diff = (p: TicketPrices, kind: Kind, paid: number) => Object.fromEntries((["PIX", "DINHEIRO", "CARTAO"] as Pay[]).map((m) => [m, Math.max(0, unitPrice(p, kind, true, m) - paid)])) as Record<Pay, number>;
const openingWarning = () => (today() < PARK.openingDate ? [`As piscinas só abrem em ${PARK.openingLabel}`] : []);

/** O que a equipe da piscina vê ao ler um QR (sócio, ingresso de visitante ou integrante de grupo). */
export async function poolView(token: string): Promise<PoolView | null> {
  const t = parseToken(token);
  if (!t) return null;
  const prices = await getPrices();

  if (t.kind === "P") {
    const pass = await db.dayPass.findUnique({ where: { id: t.id }, include: { people: { orderBy: [{ kind: "asc" }, { name: "asc" }] } } });
    if (!pass) return null;
    const blocked = pass.date !== today() ? `Ingresso vale somente no dia ${dm(pass.date)}` : null;
    return {
      token, kind: "PASS", title: `Família de ${pass.holderName}`, subtitle: `Ingresso de visitante · ${dm(pass.date)} · ${pass.people.length} pessoa(s)`, blocked, warnings: openingWarning(), focusId: null,
      people: pass.people.map((m) => {
        const pool = !blocked && m.pool;
        return { id: m.id, name: m.name, detail: `${m.kind === "CHILD" ? "Criança" : "Adulto"} · ${m.pool ? (m.upgradedAt ? "pagou a diferença" : "Parque + Piscina") : "somente Parque"}`, pool, reason: blocked ?? (m.pool ? null : "Ingresso sem piscina"), poolAt: todayOnly(m.poolAt)?.toISOString() ?? null, upgrade: !blocked && !m.pool ? diff(prices, m.kind as Kind, m.paidCents) : null, photo: null };
      }),
    };
  }

  if (t.kind === "G") {
    const m = await db.groupMember.findUnique({ where: { id: t.id }, include: { group: true } });
    if (!m) return null;
    const g = m.group, has = g.pool || !!m.upgradedAt;
    const blocked = g.status === "CANCELLED" ? "Grupo cancelado" : null;
    const pay = await (await import("./group-pay")).memberNote(g.id, m.id);
    const warnings = [...openingWarning(), ...(pay && !blocked ? [pay] : []), ...(g.visitDate && g.visitDate !== today() ? [`Visita do grupo marcada para ${dm(g.visitDate)}`] : [])];
    return {
      token, kind: "GROUP", title: m.name, subtitle: `Grupo ${g.name}`, blocked, warnings, focusId: m.id,
      people: [{ id: m.id, name: m.name, detail: `${m.kind === "CHILD" ? "Criança" : "Adulto"} · ${has ? (g.pool ? "grupo com piscina" : "pagou a diferença") : "grupo sem piscina"}`, pool: !blocked && has, reason: blocked ?? (has ? null : "Ingresso do grupo não inclui piscina"), poolAt: todayOnly(m.poolAt)?.toISOString() ?? null, upgrade: !blocked && !has ? diff(prices, m.kind as Kind, m.kind === "CHILD" ? g.childCents : g.adultCents) : null, photo: null }],
    };
  }

  // sócio: a piscina está no título; valem as mesmas regras da portaria ("já entrou hoje" é só aviso)
  const dep = t.kind === "D" ? await db.dependent.findUnique({ where: { id: t.id }, select: { titleId: true } }) : null;
  const titleId = t.kind === "T" ? t.id : dep?.titleId;
  const family = titleId ? await familyOf(titleId) : [];
  if (!family.length) return null;
  const scanned = family.find((p) => (t.kind === "D" ? p.dependentId === t.id : p.kind === "MEMBER"));
  return {
    token, kind: "MEMBER", title: scanned?.name ?? family[0].holderName, subtitle: `Sócio · título ${family[0].titleCode} de ${family[0].holderName}`, blocked: null, warnings: openingWarning(), focusId: t.kind === "D" ? t.id : family[0].token,
    people: family.map((p) => ({ id: p.dependentId ?? p.token, name: p.name, detail: p.relation, pool: p.level !== "denied", reason: p.level === "denied" ? p.reasons[0] ?? "Sem acesso" : null, poolAt: null, upgrade: null, photo: p.photoV ? { kind: p.photoKind, id: p.photoId, v: p.photoV } : null })),
  };
}

/** Marca que estas pessoas entraram na piscina (só quem está liberado). */
export async function enterPool(token: string, ids: string[]) {
  const v = await poolView(token);
  if (!v || v.kind === "MEMBER") return { ok: false as const, error: "Nada a registrar" };
  const allowed = v.people.filter((p) => p.pool && ids.includes(p.id)).map((p) => p.id);
  if (!allowed.length) return { ok: false as const, error: "Ninguém selecionado tem piscina liberada" };
  if (v.kind === "PASS") await db.dayPassPerson.updateMany({ where: { id: { in: allowed } }, data: { poolAt: new Date() } });
  else await db.groupMember.updateMany({ where: { id: { in: allowed } }, data: { poolAt: new Date() } });
  return { ok: true as const, count: allowed.length };
}

/** Cobra a diferença e libera a piscina. Valor sempre calculado no servidor; cada pessoa só paga uma vez. */
export async function upgradePool(token: string, ids: string[], payment: Pay, staffId: string) {
  const v = await poolView(token), t = parseToken(token);
  if (!v || !t || v.kind === "MEMBER") return { ok: false as const, error: "Este QR não tem diferença a pagar" };
  let total = 0; const names: string[] = [];
  for (const p of v.people.filter((x) => x.upgrade && ids.includes(x.id))) {
    const cents = p.upgrade![payment], data = { upgradedAt: new Date(), upgradeCents: cents };
    const r = v.kind === "PASS"
      ? await db.dayPassPerson.updateMany({ where: { id: p.id, pool: false }, data: { ...data, pool: true } })
      : await db.groupMember.updateMany({ where: { id: p.id, upgradedAt: null }, data });
    if (r.count) { total += cents; names.push(p.name); }
  }
  if (!names.length) return { ok: false as const, error: "Ninguém selecionado precisa pagar a diferença" };
  const { brl } = await import("./park");
  const entry = await db.entry.create({ data: { kind: "UPGRADE", personName: names.join(", ").slice(0, 200), relation: `Piscina: diferença · ${v.kind === "PASS" ? v.title : v.subtitle}`, result: "OK", reason: `${payment} ${brl(total)}`, method: "QR", staffId, valueCents: total, passId: v.kind === "PASS" ? t.id : null, groupId: v.kind === "GROUP" ? (await db.groupMember.findUnique({ where: { id: t.id }, select: { groupId: true } }))?.groupId : null } });
  const { accrueDailyCommission } = await import("./sellers");
  const pass = v.kind === "PASS" ? await db.dayPass.findUnique({ where: { id: t.id } }) : null;
  const group = v.kind === "GROUP" ? (await db.groupMember.findUnique({ where: { id: t.id }, include: { group: true } }))?.group : null;
  await accrueDailyCommission(entry.id, { exact: true, sellerId: group?.sellerId ?? pass?.sellerId ?? null, leadId: null, phone: null, name: pass?.holderName ?? (group ? `Grupo ${group.name}` : null), totalCents: total }).catch((e) => console.error("[comissao]", e));
  return { ok: true as const, total, count: names.length };
}
