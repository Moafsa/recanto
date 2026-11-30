// Taxa da plataforma quando o split do Asaas não alcança o dinheiro: vira saldo a pagar de uma conta "Plataforma",
// que segue o MESMO fluxo do vendedor (repasse diário por PIX, validação de saque, histórico e "pago por fora").
import { db } from "./db";
import { getConfig } from "./config";
import { brtDate } from "./time";

export const PLATFORM_CODE = "plataforma-taxa";
const S = (k: string) => db.setting.findUnique({ where: { key: `platform:${k}` } }).then((r) => r?.value ?? "");
const put = (k: string, value: string) => db.setting.upsert({ where: { key: `platform:${k}` }, update: { value }, create: { key: `platform:${k}`, value } });

export const splitPercent = async () => { const n = Number((await getConfig("ASAAS_SPLIT_PERCENT")).replace(",", ".")); return Number.isFinite(n) && n > 0 && n <= 100 ? n : 0; };
export const platformAccount = () => db.seller.findFirst({ where: { isPlatform: true } });

/** `since` / `outsideSince`: só conta o que for recebido depois de ligar (nada retroativo). */
export async function platformSettings() {
  const [enabled, outside, since, outsideSince] = await Promise.all([S("enabled"), S("outside"), S("since"), S("outsideSince")]);
  return { enabled: enabled === "true", outside: outside === "true", since: since ? new Date(since) : null, outsideSince: outsideSince ? new Date(outsideSince) : null };
}

export async function savePlatform(d: { enabled: boolean; outside: boolean; pixKey: string | null; pixKeyType: string | null }) {
  const before = await platformSettings(), now = new Date().toISOString();
  const data = { pixKey: d.pixKey, pixKeyType: d.pixKey ? d.pixKeyType : null };
  const acc = await platformAccount();
  if (acc) await db.seller.update({ where: { id: acc.id }, data });
  // active=false: não recebe cliente, lead, link nem aparece como vendedor; o repasse não depende disso
  else await db.seller.create({ data: { ...data, name: "Plataforma (taxa)", code: PLATFORM_CODE, isPlatform: true, active: false } });
  if (d.enabled && !before.enabled) await put("since", now);
  if (d.enabled && d.outside && !(before.enabled && before.outside)) await put("outsideSince", now);
  await put("enabled", String(d.enabled));
  await put("outside", String(d.outside));
}

type Source = { key: string; base: number; label: string };
const day = (d: Date) => brtDate(d).split("-").reverse().join("/");

/**
 * Recebimentos sem split. Com `ids`, devolve (sem filtro de data) só os desses lançamentos que continuam válidos;
 * com `since`, os novos desde então.
 */
async function sources(f: { since?: Date | null; outsideSince?: Date | null; ids?: Record<string, string[]> }): Promise<Source[]> {
  const pick = (kind: string, field: string, from?: Date | null) => (f.ids ? { id: { in: f.ids[kind] ?? [] } } : from ? { [field]: { gte: from } } : { id: { in: [] as string[] } });
  const [qr, manual, passes, upgrades, fees, groups] = await Promise.all([
    // entrada paga pelo QR do PIX Automático: o Asaas não aceita split nessa cobrança
    db.payment.findMany({ where: { kind: "ENTRY", billingType: "PIX_AUTOMATICO", status: "RECEIVED", ...pick("pay", "paidAt", f.since) }, include: { title: { include: { holder: { select: { name: true } } } } } }),
    // daqui para baixo: dinheiro recebido fora do Asaas
    db.payment.findMany({ where: { outsideAt: { not: null }, status: "RECEIVED", ...pick("pay", "outsideAt", f.outsideSince) }, include: { title: { include: { holder: { select: { name: true } } } } } }),
    db.dayPass.findMany({ where: pick("pass", "createdAt", f.outsideSince) }),
    db.entry.findMany({ where: { kind: "UPGRADE", ...pick("up", "at", f.outsideSince) } }),
    db.corkageFee.findMany({ where: pick("rolha", "createdAt", f.outsideSince) }),
    db.groupPayment.findMany({ where: { status: "PAID", method: { not: "LINK" }, ...pick("grp", "paidAt", f.outsideSince) }, include: { group: { select: { name: true } } } }),
  ]);
  const all: Source[] = [
    ...qr.map((p) => ({ key: `plat:pay:${p.id}`, base: p.valueCents, label: `Entrada pelo PIX Automático: ${p.title.holder.name ?? "sócio"}` })),
    ...manual.map((p) => ({ key: `plat:pay:${p.id}`, base: p.valueCents, label: `Título recebido por fora: ${p.title.holder.name ?? "sócio"}` })),
    ...passes.map((p) => ({ key: `plat:pass:${p.id}`, base: p.totalCents, label: `Ingresso ${day(p.createdAt)}: ${p.holderName}` })),
    ...upgrades.map((e) => ({ key: `plat:up:${e.id}`, base: e.valueCents ?? 0, label: `Diferença da piscina: ${e.personName}` })),
    ...fees.map((c) => ({ key: `plat:rolha:${c.id}`, base: c.cents, label: `Taxa de rolha: ${c.name}` })),
    ...groups.map((g) => ({ key: `plat:grp:${g.id}`, base: g.cents, label: `Grupo ${g.group.name} no balcão: ${g.payerName}` })),
  ];
  return [...new Map(all.map((s) => [s.key, s])).values()];
}

/** Lança o que falta e acerta o que foi estornado. Idempotente: um lançamento por recebimento. */
export async function syncPlatformFees() {
  const acc = await platformAccount();
  if (!acc) return { created: 0 };
  const cfg = await platformSettings(), pct = await splitPercent();

  const existing = await db.commission.findMany({ where: { sellerId: acc.id, entryId: { startsWith: "plat:" } } });
  const ids: Record<string, string[]> = {};
  for (const c of existing) { const [, kind, id] = c.entryId!.split(":"); (ids[kind] ??= []).push(id); }
  const valid = new Set(existing.length ? (await sources({ ids })).map((s) => s.key) : []);
  for (const c of existing) {
    const ok = valid.has(c.entryId!);
    if (!ok && c.status === "PENDING") await db.commission.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    else if (!ok && c.status === "PAID") await db.commission.update({ where: { id: c.id }, data: { status: "REVERSED" } });
    else if (ok && c.status === "CANCELLED") await db.commission.update({ where: { id: c.id }, data: { status: "PENDING", payoutId: null } });
  }

  if (!cfg.enabled || !pct) return { created: 0 };
  const have = new Set(existing.map((c) => c.entryId));
  let created = 0;
  for (const s of await sources({ since: cfg.since, outsideSince: cfg.outside ? cfg.outsideSince : null })) {
    const amountCents = Math.round((s.base * pct) / 100);
    if (have.has(s.key) || amountCents < 1) continue;
    await db.commission.create({ data: { sellerId: acc.id, kind: "PLATFORM", entryId: s.key, clientName: s.label.slice(0, 120), baseCents: s.base, amountCents, rate: `${String(pct).replace(".", ",")}%` } }).then(() => created++).catch(() => {});
  }
  return { created };
}
