// Integração Asaas (v3): cliente + parcelamento do título.
import { db } from "./db";
import { syncTitleStatus } from "./titles";
import { getConfig, asaasBase } from "./config";


export async function asaas<T = any>(path: string, init?: RequestInit): Promise<T> {
  const key = await getConfig("ASAAS_API_KEY");
  if (!key) throw new Error("Chave do Asaas não configurada (Admin → Integrações)");
  const res = await fetch(`${await asaasBase()}${path}`, {
    ...init,
    headers: { access_token: key, "Content-Type": "application/json", "User-Agent": "recanto-da-lagoa", ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Asaas ${res.status}: ${JSON.stringify(data)}`);
  return data as T;
}


const GONE = /404|n[aã]o encontrad|not found|inexistente|j[aá] (foi )?(exclu|remov)/i;

/** Exclui a cobrança no Asaas para parar de cobrar. Já inexistente/excluída conta como sucesso; cobrança paga não pode ser excluída (exige estorno). */
export async function deleteAsaasPayment(asaasId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try { await asaas(`/payments/${asaasId}`, { method: "DELETE" }); return { ok: true }; }
  catch (e) {
    const m = (e as Error).message;
    if (GONE.test(m)) return { ok: true };
    return { ok: false, error: m.slice(0, 200) };
  }
}

/** Cancela no Asaas (e no sistema) todas as cobranças em aberto do título. Para na primeira falha do Asaas, sem marcar essa como cancelada. */
export async function cancelOpenCharges(titleId: string): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const open = await db.payment.findMany({ where: { titleId, status: { in: ["PENDING", "OVERDUE"] } } });
  let count = 0;
  for (const p of open) {
    if (p.asaasId) {
      const r = await deleteAsaasPayment(p.asaasId);
      if (!r.ok) return { ok: false, error: `Não foi possível cancelar uma cobrança no Asaas (${r.error}).` };
    }
    await db.payment.update({ where: { id: p.id }, data: { status: "CANCELLED", paidAt: null } });
    count++;
  }
  await syncTitleStatus(titleId);
  return { ok: true, count };
}

const reais = (cents: number) => Math.round(cents) / 100;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

export async function ensureCustomer(input: { name: string; email?: string | null; phone?: string | null; cpfCnpj: string }) {
  const found = await asaas<{ data: { id: string }[] }>(`/customers?cpfCnpj=${input.cpfCnpj}`);
  if (found.data?.[0]) return found.data[0].id;
  const created = await asaas<{ id: string }>("/customers", {
    method: "POST",
    body: JSON.stringify({
      name: input.name,
      email: input.email || undefined,
      mobilePhone: input.phone?.replace(/^55/, "") || undefined,
      cpfCnpj: input.cpfCnpj,
      notificationDisabled: false,
    }),
  });
  return created.id;
}

export type BillingType = "PIX" | "BOLETO" | "CREDIT_CARD" | "UNDEFINED";

/**
 * Taxa de manutenção da plataforma: repasse automático (split do Asaas) para a carteira configurada.
 * Sem carteira ou percentual válido, não aplica split.
 */
export async function splitConfig() {
  const walletId = (await getConfig("ASAAS_SPLIT_WALLET_ID")).trim();
  const percent = Number((await getConfig("ASAAS_SPLIT_PERCENT")).replace(",", "."));
  if (!walletId || !Number.isFinite(percent) || percent <= 0 || percent > 100) return null;
  return { walletId, percent };
}

/** No cartão a taxa da operadora é paga pelo cliente: soma-se à fatura para o parque receber o valor cheio. */
export async function cardFeeConfig() {
  const pass = (await getConfig("ASAAS_CARD_PASS_FEE")) !== "false";
  const pct = Number((await getConfig("ASAAS_CARD_FEE_PERCENT")).replace(",", "."));
  const fixed = Number((await getConfig("ASAAS_CARD_FEE_FIXED")).replace(",", "."));
  return { pass, pct: Number.isFinite(pct) && pct >= 0 ? pct : 2.99, fixedCents: Math.round((Number.isFinite(fixed) && fixed >= 0 ? fixed : 0.49) * 100) };
}

/** Valor bruto que o cliente paga no cartão para o parque receber `netCents` líquidos. */
export async function cardGross(netCents: number) {
  const c = await cardFeeConfig();
  if (!c.pass) return { grossCents: netCents, feeCents: 0 };
  const gross = Math.ceil(((netCents + c.fixedCents) / (1 - c.pct / 100)) - 1e-9);
  return { grossCents: gross, feeCents: gross - netCents };
}

/** Split de uma cobrança: no cartão o percentual incide sobre o valor SEM a taxa da operadora; nas demais, sobre a fatura. */
async function splitFor(netCents: number, card: boolean) {
  const c = await splitConfig();
  if (!c) return {};
  return { split: [card ? { walletId: c.walletId, fixedValue: Math.round(netCents * c.percent / 100) / 100 } : { walletId: c.walletId, percentualValue: c.percent }] };
}

/**
 * Gera a entrada (vence em 2 dias) + o saldo (1º vencimento em 30 dias). Cada cobrança tem seu link.
 * PIX/boleto: parcelamento do Asaas. Cartão: uma cobrança por parcela, cada uma com a taxa do cartão somada.
 */
export async function chargeTitle(titleId: string, cpfCnpj: string, billingType: BillingType = "PIX") {
  try { return await chargeTitleInner(titleId, cpfCnpj, billingType); }
  catch (e) {
    // falhou no meio: não deixa cobranças órfãs no Asaas (nem registros abertos no sistema)
    await cancelOpenCharges(titleId).catch(() => {});
    throw e;
  }
}

async function chargeTitleInner(titleId: string, cpfCnpj: string, billingType: BillingType) {
  const title = await db.title.findUniqueOrThrow({ where: { id: titleId }, include: { holder: true } });
  const holder = title.holder;
  const customer = await ensureCustomer({
    name: holder.name || "Sócio Recanto da Lagoa",
    email: holder.email, phone: holder.phone, cpfCnpj,
  });
  const card = billingType === "CREDIT_CARD";
  const now = new Date();

  const eg = card ? await cardGross(title.entryCents) : { grossCents: title.entryCents, feeCents: 0 };
  const entry = await asaas<{ id: string; invoiceUrl: string; dueDate: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType, value: reais(eg.grossCents), dueDate: isoDate(addDays(now, 2)),
      description: `Entrada – Título de Sócio ${title.code ?? title.number}${eg.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `${title.id}:ENTRY`,
      ...(await splitFor(title.entryCents, card)),
    }),
  });
  await db.payment.create({
    data: { titleId, asaasId: entry.id, kind: "ENTRY", number: 0, valueCents: title.entryCents, feeCents: eg.feeCents, dueDate: new Date(entry.dueDate), billingType, invoiceUrl: entry.invoiceUrl },
  });

  if (card) {
    const pg = await cardGross(title.installmentCents);
    for (let n = 1; n <= title.installments; n++) {
      const due = addDays(now, 30); due.setMonth(due.getMonth() + (n - 1));
      const p = await asaas<{ id: string; invoiceUrl: string; dueDate: string }>("/payments", {
        method: "POST",
        body: JSON.stringify({
          customer, billingType, value: reais(pg.grossCents), dueDate: isoDate(due),
          description: `Título de Sócio ${title.code ?? title.number} · parcela ${n} de ${title.installments}${pg.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `${title.id}:INST:${n}`,
          ...(await splitFor(title.installmentCents, true)),
        }),
      });
      await db.payment.create({
        data: { titleId, asaasId: p.id, kind: "INSTALLMENT", number: n, valueCents: title.installmentCents, feeCents: pg.feeCents, dueDate: new Date(p.dueDate), billingType, invoiceUrl: p.invoiceUrl },
      });
    }
    return { entryUrl: entry.invoiceUrl, entryGrossCents: eg.grossCents, entryFeeCents: eg.feeCents, installmentGrossCents: pg.grossCents, installmentFeeCents: pg.feeCents };
  }

  // PIX / boleto: saldo = total − entrada, dividido no valor de parcela da opção escolhida.
  const inst = await asaas<{ data?: { id: string; invoiceUrl: string; dueDate: string }[] }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType, dueDate: isoDate(addDays(now, 30)),
      installmentCount: title.installments, installmentValue: reais(title.installmentCents),
      description: `Título de Sócio ${title.code ?? title.number}`, externalReference: `${title.id}:INST`,
      ...(await splitFor(title.installmentCents, false)),
    }),
  });
  // Asaas devolve a 1ª parcela; lista as demais pelo installment id.
  const installmentId = (inst as any).installment as string | undefined;
  let list: { data: { id: string; invoiceUrl: string; dueDate: string; value: number }[] };
  try {
    list = installmentId
      ? await asaas<{ data: { id: string; invoiceUrl: string; dueDate: string; value: number }[] }>(`/installments/${installmentId}/payments`)
      : { data: [inst as any] };
  } catch (e) {
    if (installmentId) await asaas(`/installments/${installmentId}`, { method: "DELETE" }).catch(() => {});
    throw e;
  }
  let n = 1;
  for (const p of list.data.sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
    await db.payment.create({
      data: { titleId, asaasId: p.id, kind: "INSTALLMENT", number: n++, valueCents: title.installmentCents, dueDate: new Date(p.dueDate), billingType, invoiceUrl: p.invoiceUrl },
    });
  }
  return { entryUrl: entry.invoiceUrl, entryGrossCents: title.entryCents, entryFeeCents: 0, installmentGrossCents: title.installmentCents, installmentFeeCents: 0 };
}

/** Gera a fatura (Asaas) de uma cobrança que ainda não tem link (lançada à mão). Cartão soma a taxa; o split segue a configuração. */
export async function chargeExisting(paymentId: string, billingType: BillingType = "PIX") {
  const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { title: { include: { holder: true } } } });
  if (p.invoiceUrl) return { url: p.invoiceUrl, grossCents: p.valueCents + p.feeCents, feeCents: p.feeCents, reused: true };
  if (p.status !== "PENDING" && p.status !== "OVERDUE") throw new Error("Esta cobrança não está em aberto.");
  const cpf = p.title.holder.cpf;
  if (!cpf) throw new Error("Falta o CPF do titular no cadastro.");
  const card = billingType === "CREDIT_CARD";
  const g = card ? await cardGross(p.valueCents) : { grossCents: p.valueCents, feeCents: 0 };
  const customer = await ensureCustomer({ name: p.title.holder.name || "Sócio Recanto da Lagoa", email: p.title.holder.email, phone: p.title.holder.phone, cpfCnpj: cpf });
  const due = p.dueDate.getTime() > Date.now() ? p.dueDate : addDays(new Date(), 1);
  const label = p.kind === "ENTRY" ? "Entrada" : p.kind === "RENEWAL" ? "Renovação anual" : `Parcela ${p.number} de ${p.title.installments}`;
  const r = await asaas<{ id: string; invoiceUrl: string; dueDate: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType, value: reais(g.grossCents), dueDate: isoDate(due),
      description: `${label} · Título de Sócio ${p.title.code ?? p.title.number}${g.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `${p.titleId}:PAY:${p.id}`,
      ...(await splitFor(p.valueCents, card)),
    }),
  });
  await db.payment.update({ where: { id: p.id }, data: { asaasId: r.id, invoiceUrl: r.invoiceUrl, billingType, feeCents: g.feeCents, dueDate: new Date(r.dueDate) } });
  return { url: r.invoiceUrl, grossCents: g.grossCents, feeCents: g.feeCents, reused: false };
}

/** Valor da renovação anual (centavos), definido em Admin → Configurações. null = ainda não definido. */
export async function renewalPriceCents(): Promise<number | null> {
  const row = await db.setting.findUnique({ where: { key: "renewalCents" } });
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Cobrança da renovação anual de um título (reaproveita a em aberto, se houver). */
export async function chargeRenewal(titleId: string, cpfCnpj: string, billingType: BillingType = "PIX") {
  const title = await db.title.findUniqueOrThrow({ where: { id: titleId }, include: { holder: true, payments: true } });
  const open = title.payments.find((p) => p.kind === "RENEWAL" && (p.status === "PENDING" || p.status === "OVERDUE") && p.invoiceUrl);
  if (open) return { url: open.invoiceUrl!, grossCents: open.valueCents + open.feeCents, feeCents: open.feeCents, reused: true };
  const price = await renewalPriceCents();
  if (!price) throw new Error("O valor da renovação ainda não foi definido (Admin → Configurações).");
  const card = billingType === "CREDIT_CARD";
  const g = card ? await cardGross(price) : { grossCents: price, feeCents: 0 };
  const customer = await ensureCustomer({ name: title.holder.name || "Sócio Recanto da Lagoa", email: title.holder.email, phone: title.holder.phone, cpfCnpj });
  const n = title.payments.filter((p) => p.kind === "RENEWAL").length + 1;
  const p = await asaas<{ id: string; invoiceUrl: string; dueDate: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType, value: reais(g.grossCents), dueDate: isoDate(addDays(new Date(), 3)),
      description: `Renovação do Título de Sócio ${title.code ?? title.number} (12 meses)${g.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `${title.id}:RENEW:${n}`,
      ...(await splitFor(price, card)),
    }),
  });
  await db.payment.create({ data: { titleId, asaasId: p.id, kind: "RENEWAL", number: n, valueCents: price, feeCents: g.feeCents, dueDate: new Date(p.dueDate), billingType, invoiceUrl: p.invoiceUrl } });
  return { url: p.invoiceUrl, grossCents: g.grossCents, feeCents: g.feeCents, reused: false };
}

/** Fatura única do grupo de visitação (PIX, boleto ou cartão com a taxa do cartão somada). Reaproveita a fatura se o total não mudou. */
export async function chargeGroup(groupId: string, input: { name: string; cpfCnpj: string; billing: BillingType }) {
  const { totals } = await import("./groups");
  const g = await db.group.findUniqueOrThrow({ where: { id: groupId }, include: { members: true } });
  if (g.status === "PAID") throw new Error("Este grupo já está pago.");
  const t = totals(g, g.members), net = t.totalCents;
  if (t.visitCents < 100) throw new Error("O grupo ainda não tem pessoas (ou o total é zero).");
  const card = input.billing === "CREDIT_CARD";
  const gr = card ? await cardGross(net) : { grossCents: net, feeCents: 0 };
  if (g.asaasId && g.invoiceUrl && g.invoiceCents === gr.grossCents && g.billing === input.billing) return { url: g.invoiceUrl, grossCents: gr.grossCents, feeCents: gr.feeCents, reused: true };
  if (g.asaasId) await deleteAsaasPayment(g.asaasId).catch(() => {}); // total/forma mudou: cancela a fatura antiga
  const customer = await ensureCustomer({ name: input.name, cpfCnpj: input.cpfCnpj });
  const p = await asaas<{ id: string; invoiceUrl: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType: input.billing, value: reais(gr.grossCents), dueDate: isoDate(addDays(new Date(), 3)),
      description: `Visita do grupo "${g.name}"${g.visitDate ? ` em ${g.visitDate.split("-").reverse().join("/")}` : ""}: ${g.members.length ? `${g.members.length} pessoa(s)` : "valor fechado"}${t.corkageCents ? ` + taxa de rolha (${(t.corkageCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})` : ""}${gr.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `GROUP:${g.id}`,
      ...(await splitFor(net, card)),
    }),
  });
  await db.group.update({ where: { id: g.id }, data: { asaasId: p.id, invoiceUrl: p.invoiceUrl, invoiceCents: gr.grossCents, billing: input.billing, status: "INVOICED" } });
  return { url: p.invoiceUrl, grossCents: gr.grossCents, feeCents: gr.feeCents, reused: false };
}

/** Cria no Asaas a cobrança de uma fatura avulsa (no cartão soma a taxa da operadora). */
export async function chargeExtra(input: { name: string; cpfCnpj: string; phone?: string | null; netCents: number; description: string; billing: BillingType; ref: string }) {
  const card = input.billing === "CREDIT_CARD";
  const gr = card ? await cardGross(input.netCents) : { grossCents: input.netCents, feeCents: 0 };
  const customer = await ensureCustomer({ name: input.name, cpfCnpj: input.cpfCnpj, phone: input.phone });
  const p = await asaas<{ id: string; invoiceUrl: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer, billingType: input.billing, value: reais(gr.grossCents), dueDate: isoDate(addDays(new Date(), 3)),
      description: `${input.description}${gr.feeCents ? " (inclui taxa do cartão)" : ""}`, externalReference: `EXTRA:${input.ref}`,
      ...(await splitFor(input.netCents, card)),
    }),
  });
  return { id: p.id, url: p.invoiceUrl, grossCents: gr.grossCents, feeCents: gr.feeCents };
}

/** Mapeia evento do webhook Asaas → estado interno. */
export async function applyWebhook(event: string, payment: { id: string; status?: string; paymentDate?: string }) {
  const local = await db.payment.findUnique({ where: { asaasId: payment.id } });
  if (!local) {
    await applyGroupWebhook(event, payment).catch((e) => console.error("[grupo-webhook]", e));
    const { applyExtraWebhook } = await import("./extras");
    await applyExtraWebhook(event, payment).catch((e) => console.error("[avulsa-webhook]", e));
    return;
  }
  const map: Record<string, string> = {
    PAYMENT_RECEIVED: "RECEIVED", PAYMENT_CONFIRMED: "RECEIVED",
    PAYMENT_OVERDUE: "OVERDUE", PAYMENT_REFUNDED: "REFUNDED", PAYMENT_DELETED: "CANCELLED",
  };
  const status = map[event];
  if (!status) return;
  await db.payment.update({
    where: { id: local.id },
    data: { status, paidAt: status === "RECEIVED" ? new Date(payment.paymentDate || Date.now()) : null },
  });
  await syncTitleStatus(local.titleId);
}

/** Pagamento da fatura de um grupo: marca pago e gera a comissão de diária do vendedor (sobre o valor líquido do grupo). */
async function applyGroupWebhook(event: string, payment: { id: string; paymentDate?: string }) {
  const g = await db.group.findUnique({ where: { asaasId: payment.id }, include: { members: true } });
  if (!g) return;
  if (event === "PAYMENT_RECEIVED" || event === "PAYMENT_CONFIRMED") {
    if (g.status === "PAID") return;
    await db.group.update({ where: { id: g.id }, data: { status: "PAID", paidAt: new Date(payment.paymentDate || Date.now()) } });
    const { accrueGroupCommission } = await import("./sellers");
    await accrueGroupCommission(g.id);
  } else if ((event === "PAYMENT_REFUNDED" || event === "PAYMENT_DELETED") && g.status !== "CANCELLED") {
    await db.group.update({ where: { id: g.id }, data: { status: g.status === "PAID" ? "INVOICED" : g.status, paidAt: null } });
    const { cancelGroupCommission } = await import("./sellers");
    await cancelGroupCommission(g.id);
  }
}
