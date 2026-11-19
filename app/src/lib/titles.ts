import { randomBytes } from "crypto";
import { db, promoSlots } from "./db";
import { TITLE_PLAN } from "./park";
import { sendTitleActivated } from "./mail";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I/L para não confundir
/** Código público do título: 6 caracteres aleatórios, sempre com letras E números (não dá para adivinhar o próximo). */
export async function newTitleCode() {
  for (;;) {
    const c = Array.from(randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    if (!/\d.*\d/.test(c) || !/[A-Z].*[A-Z]/.test(c)) continue;
    if (!(await db.title.findUnique({ where: { code: c }, select: { id: true } }))) return c;
  }
}
/** Como o título aparece para as pessoas (código; títulos antigos sem código caem no nº sequencial). */
export const titleLabel = (t: { code?: string | null; number: number }) => t.code ?? String(t.number).padStart(3, "0");

export type DepInput = { name: string; relation: string; birthDate?: string | null; cpf?: string | null };

/** Cria o título (lote PROMO enquanto houver vaga) com dependentes. Não gera cobrança. */
export async function createTitle(opts: { holderId: string; installments: 3 | 6 | 12; dependents?: DepInput[]; lot?: "PROMO" | "NORMAL"; notes?: string }) {
  const option = TITLE_PLAN.options.find((o) => o.installments === opts.installments)!;
  const slots = await promoSlots();
  const lot = opts.lot ?? (slots.left > 0 ? "PROMO" : "NORMAL");
  const last = await db.title.aggregate({ _max: { number: true } });
  return db.title.create({
    data: {
      number: (last._max.number ?? 0) + 1,
      code: await newTitleCode(),
      holderId: opts.holderId,
      lot,
      totalCents: lot === "PROMO" ? TITLE_PLAN.promoCents : TITLE_PLAN.normalCents,
      entryCents: TITLE_PLAN.entryCents,
      installments: option.installments,
      installmentCents: option.valueCents,
      notes: opts.notes,
      dependents: { create: (opts.dependents ?? []).map((d) => ({ name: d.name, relation: d.relation, cpf: d.cpf ? d.cpf.replace(/\D/g, "") : null, birthDate: d.birthDate ? new Date(d.birthDate) : null })) },
    },
  });
}

/** Agenda entrada (2 dias) + parcelas mensais localmente, sem Asaas (cobrança manual / dinheiro). */
export async function scheduleLocalPayments(titleId: string) {
  const t = await db.title.findUniqueOrThrow({ where: { id: titleId } });
  const now = Date.now();
  const day = 86400000;
  const rows = [{ titleId, kind: "ENTRY", number: 0, valueCents: t.entryCents, dueDate: new Date(now + 2 * day), billingType: "MANUAL" }];
  for (let i = 1; i <= t.installments; i++) {
    const d = new Date(now + 30 * day);
    d.setMonth(d.getMonth() + (i - 1));
    rows.push({ titleId, kind: "INSTALLMENT", number: i, valueCents: t.installmentCents, dueDate: d, billingType: "MANUAL" });
  }
  await db.payment.createMany({ data: rows });
}

export const TITLE_MONTHS = 12;
export const addMonths = (d: Date, n: number) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };

/**
 * Regras de negócio ao mudar o status de um pagamento (compartilhado com o webhook e a baixa manual).
 * - entrada paga → ativo (e a vigência de 12 meses começa);
 * - renovação paga → soma 12 meses à vigência (a partir do vencimento atual, ou de hoje se já venceu);
 * - vigência vencida → "EXPIRED".
 */
export async function syncTitleStatus(titleId: string) {
  const t = await db.title.findUnique({ where: { id: titleId }, include: { payments: true } });
  if (!t || t.status === "CANCELLED") return;
  const now = new Date();
  const entry = t.payments.find((p) => p.kind === "ENTRY");
  const entryPaid = entry?.status === "RECEIVED";
  const overdue = t.payments.some((p) => p.kind !== "RENEWAL" && p.status === "OVERDUE");

  let validUntil = t.validUntil;
  for (const r of t.payments.filter((p) => p.kind === "RENEWAL" && p.status === "RECEIVED" && !p.appliedAt)) {
    validUntil = addMonths(validUntil && validUntil > now ? validUntil : now, TITLE_MONTHS);
    await db.payment.update({ where: { id: r.id }, data: { appliedAt: now } });
  }

  let status = t.status;
  if (!entryPaid) status = "PENDING";
  else if (validUntil && validUntil < now) status = "EXPIRED";
  else status = overdue ? "OVERDUE" : "ACTIVE";

  const activating = (status === "ACTIVE" || status === "OVERDUE") && !t.activatedAt;
  if (activating && !validUntil) validUntil = addMonths(now, TITLE_MONTHS);
  if (status !== t.status || activating || validUntil?.getTime() !== t.validUntil?.getTime()) {
    await db.title.update({ where: { id: t.id }, data: { status, activatedAt: t.activatedAt ?? (activating ? now : null), validUntil } });
    if (status === "ACTIVE" && !t.activatedAt) {
      const holder = await db.user.findUnique({ where: { id: t.holderId } });
      if (holder?.email) await sendTitleActivated(holder.email, holder.name || "sócio", titleLabel(t));
      // Lead correspondente (mesmo telefone/e-mail) passa a "Fechado" — alimenta o resumo diário.
      const ors = [holder?.phone ? { phone: holder.phone } : null, holder?.email ? { email: holder.email } : null].filter(Boolean) as { phone?: string; email?: string }[];
      if (ors.length) await db.lead.updateMany({ where: { OR: ors, status: { notIn: ["WON", "LOST"] } }, data: { status: "WON" } });
    }
  }
  // comissão do vendedor (entrada/renovação paga) e estorno; import dinâmico evita ciclo com asaas.ts
  await import("./sellers").then((m) => m.accrueTitleCommissions(titleId)).catch((e) => console.error("[comissao]", e));
}
