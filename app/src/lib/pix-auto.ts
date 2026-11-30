// PIX Automático do Asaas para o título parcelado (Jornada 3, modo MANUAL).
// O cliente paga a ENTRADA num QR que também pede a autorização; depois o sistema cria cada parcela poucos dias antes do
// vencimento, ligada à autorização, e o banco debita. Se a autorização não vingar ou for cancelada, volta ao PIX comum.
// Documentação: https://docs.asaas.com/docs/pix-automatico
import { randomBytes } from "crypto";
import { db } from "./db";
import { asaas, ensureCustomer, splitFor } from "./asaas";
import { getConfig } from "./config";
import { brtDate } from "./time";
import { audit } from "./notices";
import { syncTitleStatus } from "./titles";

const DAY = 86400000;
const QR_SECONDS = 86400; // o QR da entrada vale 24 h
// Asaas pede a parcela entre 2 e 10 dias ÚTEIS antes do vencimento. Margem para feriados: criamos entre 8 e 3.
const MAX_BD = 8, MIN_BD = 3;
const LIVE = ["CREATED", "ACTIVE"];
const reais = (c: number) => Math.round(c) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export const pixAutoEnabled = async () => (await getConfig("ASAAS_PIX_AUTOMATIC")) === "true";

/** Dias úteis (seg–sex) depois de hoje até o vencimento, inclusive. Negativo/0 = vence hoje ou já passou. */
export function businessDaysUntil(dueIso: string, todayIso = brtDate()) {
  let n = 0;
  for (let t = Date.parse(`${todayIso}T12:00:00Z`) + DAY, end = Date.parse(`${dueIso}T12:00:00Z`); t <= end; t += DAY) { const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

// o app roda com 1 réplica (como o agendador): uma fila por título evita que webhook e agendador criem a mesma cobrança
const queue = new Map<string, Promise<unknown>>();
function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (queue.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  queue.set(key, next);
  return next.finally(() => { if (queue.get(key) === next) queue.delete(key); });
}

async function pageUrl(token: string) {
  return `${((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "")}/pix-automatico/${token}`;
}

/** Cria a autorização e agenda localmente entrada + parcelas. Lança erro se o Asaas recusar (quem chama usa o PIX comum). */
export async function createAuto(titleId: string, cpfCnpj: string) {
  const title = await db.title.findUniqueOrThrow({ where: { id: titleId }, include: { holder: true } });
  const customer = await ensureCustomer({ name: title.holder.name || "Sócio Recanto da Lagoa", email: title.holder.email, phone: title.holder.phone, cpfCnpj });
  const now = new Date();
  const dues = Array.from({ length: title.installments }, (_, k) => { const d = new Date(now.getTime() + 30 * DAY); d.setMonth(d.getMonth() + k); return d; });
  const code = title.code ?? String(title.number);
  const contractId = `TIT${code}-${randomBytes(6).toString("hex")}`.slice(0, 35);
  const r = await asaas<{ id: string; status?: string; payload?: string; encodedImage?: string; immediateQrCode?: { conciliationIdentifier?: string; expirationDate?: string } }>("/pix/automatic/authorizations", {
    method: "POST",
    body: JSON.stringify({
      customerId: customer, contractId, frequency: "MONTHLY", startDate: iso(dues[0]), finishDate: iso(new Date(dues[dues.length - 1].getTime() + 10 * DAY)),
      value: reais(title.installmentCents), description: `Titulo ${code} parcelas`.slice(0, 35), paymentCreationMode: "MANUAL", retryPolicy: "ALLOW_THREE_IN_SEVEN_DAYS",
      immediateQrCode: { originalValue: reais(title.entryCents), expirationSeconds: QR_SECONDS, description: `Entrada titulo ${code}`.slice(0, 35) },
    }),
  });
  if (!r.id || !r.payload) {
    if (r.id) await asaas(`/pix/automatic/authorizations/${r.id}`, { method: "DELETE" }).catch(() => {});
    throw new Error("O Asaas não devolveu o QR Code do PIX Automático");
  }
  const token = randomBytes(18).toString("base64url"), url = await pageUrl(token);
  await db.pixAuthorization.create({ data: { token, titleId, asaasId: r.id, customerId: customer, entryCents: title.entryCents, installmentCents: title.installmentCents, payload: r.payload, qrImage: r.encodedImage ?? null, conciliationId: r.immediateQrCode?.conciliationIdentifier ?? null, qrExpiresAt: new Date(Date.now() + QR_SECONDS * 1000) } });
  await db.payment.createMany({ data: [
    { titleId, kind: "ENTRY", number: 0, valueCents: title.entryCents, dueDate: new Date(now.getTime() + DAY), billingType: "PIX_AUTOMATICO", invoiceUrl: url },
    ...dues.map((d, k) => ({ titleId, kind: "INSTALLMENT", number: k + 1, valueCents: title.installmentCents, dueDate: new Date(iso(d)), billingType: "PIX_AUTOMATICO" })),
  ] });
  await audit({ channel: "ASAAS", action: "PIX_AUTO_CRIADO", detail: `Título ${code}: autorização ${r.id}` });
  return { entryUrl: url };
}

/** A autorização ainda manda nesta cobrança? (então não se gera fatura comum para ela, para não cobrar duas vezes) */
export async function autoHolds(payment: { titleId: string; billingType: string; asaasId: string | null; kind: string }) {
  if (payment.billingType !== "PIX_AUTOMATICO" || payment.asaasId || payment.kind !== "INSTALLMENT") return false;
  return !!(await db.pixAuthorization.findFirst({ where: { titleId: payment.titleId, status: { in: LIVE }, fallbackAt: null } }));
}

type Auth = NonNullable<Awaited<ReturnType<typeof db.pixAuthorization.findUnique>>>;
type Remote = { id: string; status: string; invoiceUrl?: string; billingType?: string; value?: number; customer?: string; pixQrCodeId?: string | null; externalReference?: string | null; dateCreated?: string; deleted?: boolean };
const PAID = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"];

/** O Asaas cria a cobrança do QR da entrada sem referência nossa: reconhecemos pelo identificador do QR ou por cliente + valor + data. */
function isInitial(p: Remote, a: Auth) {
  if (a.conciliationId && p.pixQrCodeId === a.conciliationId) return true;
  return p.billingType === "PIX" && !p.externalReference && Math.round((p.value ?? 0) * 100) === a.entryCents && (!p.dateCreated || p.dateCreated >= brtDate(a.createdAt));
}

/** Webhook de cobrança que não conhecemos: se for a entrada paga pelo QR, liga à linha da entrada e devolve o registro. */
export async function matchInitialPayment(payment: Remote) {
  if (!payment.customer) return null;
  const auths = await db.pixAuthorization.findMany({ where: { customerId: payment.customer, createdAt: { gte: new Date(Date.now() - 5 * DAY) } }, orderBy: { createdAt: "desc" } });
  const ordered = [...auths.filter((a) => a.conciliationId && a.conciliationId === payment.pixQrCodeId), ...auths];
  for (const a of ordered) {
    if (!isInitial(payment, a)) continue;
    const row = await db.payment.findFirst({ where: { titleId: a.titleId, kind: "ENTRY", asaasId: null, billingType: "PIX_AUTOMATICO" } });
    if (!row) continue;
    return db.payment.update({ where: { id: row.id }, data: { asaasId: payment.id } });
  }
  return null;
}

/** Cobrança PIX comum para uma linha ainda sem cobrança no Asaas (não duplica: antes procura pela referência). */
async function plainCharge(a: Auth, row: { id: string; kind: string; number: number; valueCents: number; dueDate: Date }, label: string, authorizationId?: string) {
  const ref = `${a.titleId}:${row.kind === "ENTRY" ? "ENTRY" : `INST:${row.number}`}:AUTO:${a.id}`;
  const found = (await asaas<{ data: Remote[] }>(`/payments?externalReference=${encodeURIComponent(ref)}`)).data?.find((p) => !p.deleted);
  const today = brtDate();
  let due = iso(row.dueDate);
  if (!authorizationId && due <= today) due = iso(new Date(Date.parse(`${today}T12:00:00Z`) + 2 * DAY));
  const p = found ?? await asaas<Remote>("/payments", {
    method: "POST",
    body: JSON.stringify({ customer: a.customerId, billingType: "PIX", value: reais(row.valueCents), dueDate: due, description: label, externalReference: ref, ...(authorizationId ? { pixAutomaticAuthorizationId: authorizationId } : {}), ...(await splitFor(row.valueCents, false)) }),
  });
  await db.payment.update({ where: { id: row.id }, data: { asaasId: p.id, invoiceUrl: p.invoiceUrl, billingType: authorizationId ? "PIX_AUTOMATICO" : "PIX", ...(found ? {} : { dueDate: new Date(due) }) } });
}

const label = (t: { code: string | null; number: number; installments: number }, row: { kind: string; number: number }) =>
  `${row.kind === "ENTRY" ? "Entrada" : `Parcela ${row.number} de ${t.installments}`} – Título de Sócio ${t.code ?? t.number}`;

/** Autorização morta: tudo o que ainda não tem cobrança vira PIX comum, com link para o sócio. */
async function fallback(a: Auth, why: string) {
  const title = await db.title.findUniqueOrThrow({ where: { id: a.titleId } });
  if (title.status === "CANCELLED") return;
  const entry = await db.payment.findFirst({ where: { titleId: a.titleId, kind: "ENTRY", billingType: "PIX_AUTOMATICO", asaasId: null, status: { in: ["PENDING", "OVERDUE"] } } });
  if (entry) {
    // antes de cobrar a entrada de novo, confere no Asaas se ela já foi paga pelo QR (se a consulta falhar, nada é criado)
    const list = (await asaas<{ data: Remote[] }>(`/payments?customer=${a.customerId}&limit=50`)).data ?? [];
    const known = new Set((await db.payment.findMany({ where: { asaasId: { in: list.map((p) => p.id) } }, select: { asaasId: true } })).map((p) => p.asaasId));
    const paid = list.find((p) => !p.deleted && !known.has(p.id) && PAID.includes(p.status) && isInitial(p, a));
    if (paid) await db.payment.update({ where: { id: entry.id }, data: { asaasId: paid.id, status: "RECEIVED", paidAt: new Date(), invoiceUrl: paid.invoiceUrl ?? entry.invoiceUrl } });
    else await plainCharge(a, entry, label(title, entry));
  }
  for (const row of await db.payment.findMany({ where: { titleId: a.titleId, kind: "INSTALLMENT", billingType: "PIX_AUTOMATICO", asaasId: null, status: { in: ["PENDING", "OVERDUE"] } }, orderBy: { number: "asc" } })) await plainCharge(a, row, label(title, row));
  await db.pixAuthorization.update({ where: { id: a.id }, data: { fallbackAt: new Date() } });
  await audit({ channel: "ASAAS", action: "PIX_AUTO_VOLTOU_PIX", detail: `Título ${title.code ?? title.number}: ${why}. Cobranças restantes geradas como PIX comum.` });
  await syncTitleStatus(a.titleId);
}

/** Sincroniza uma autorização com o Asaas (a situação vem da consulta, não do corpo do webhook) e faz o que estiver na hora. */
export async function processAuth(id: string) {
  const first = await db.pixAuthorization.findUnique({ where: { id } });
  if (!first) return;
  return locked(first.titleId, async () => {
    let a = (await db.pixAuthorization.findUnique({ where: { id } }))!;
    if (a.fallbackAt || a.status === "FINISHED") return;
    const title = await db.title.findUniqueOrThrow({ where: { id: a.titleId } });
    if (title.status === "CANCELLED") return;
    if (LIVE.includes(a.status)) {
      const remote = await asaas<{ status?: string; cancellationReason?: string }>(`/pix/automatic/authorizations/${a.asaasId}`);
      if (remote.status && remote.status !== a.status) a = await db.pixAuthorization.update({ where: { id }, data: { status: remote.status, reason: remote.cancellationReason ?? null, activatedAt: remote.status === "ACTIVE" ? new Date() : a.activatedAt } });
    }
    if (a.status === "CREATED") {
      if (a.qrExpiresAt.getTime() + 2 * 3600_000 > Date.now()) return;
      await asaas(`/pix/automatic/authorizations/${a.asaasId}`, { method: "DELETE" }); // se falhar, tenta na próxima volta
      a = await db.pixAuthorization.update({ where: { id }, data: { status: "EXPIRED" } });
    }
    if (a.status !== "ACTIVE") return fallback(a, `autorização ${a.status.toLowerCase()}${a.reason ? ` (${a.reason})` : ""}`);

    // ativa: a documentação do Asaas só ativa depois do pagamento do QR inicial
    const entry = await db.payment.findFirst({ where: { titleId: a.titleId, kind: "ENTRY", billingType: "PIX_AUTOMATICO", status: { in: ["PENDING", "OVERDUE"] } } });
    if (entry) { await db.payment.update({ where: { id: entry.id }, data: { status: "RECEIVED", paidAt: new Date() } }); await syncTitleStatus(a.titleId); }
    const rows = await db.payment.findMany({ where: { titleId: a.titleId, kind: "INSTALLMENT" }, orderBy: { number: "asc" } });
    if (rows.length && rows.every((r) => r.status === "RECEIVED")) {
      await asaas(`/pix/automatic/authorizations/${a.asaasId}`, { method: "DELETE" }).catch(() => {});
      await db.pixAuthorization.update({ where: { id }, data: { status: "FINISHED" } });
      return;
    }
    for (const row of rows.filter((r) => !r.asaasId && r.billingType === "PIX_AUTOMATICO" && ["PENDING", "OVERDUE"].includes(r.status))) {
      const bd = businessDaysUntil(iso(row.dueDate));
      if (bd > MAX_BD) continue;
      if (bd >= MIN_BD) await plainCharge(a, row, label(title, row), a.asaasId);
      else {
        // passou da janela do débito automático: esta parcela vai como PIX comum, com link
        await plainCharge(a, row, label(title, row));
        await audit({ channel: "ASAAS", action: "PIX_AUTO_FORA_DA_JANELA", detail: `Título ${title.code ?? title.number}, parcela ${row.number}: gerada como PIX comum` });
      }
    }
  });
}

export async function runPixAuto() {
  for (const a of await db.pixAuthorization.findMany({ where: { fallbackAt: null, status: { not: "FINISHED" }, title: { status: { not: "CANCELLED" } } }, select: { id: true } }))
    await processAuth(a.id).catch((e) => console.error("[pix-auto]", a.id, e instanceof Error ? e.message : e));
}

/** Débito recusado: pede nova tentativa (até 3, dentro de 7 dias do vencimento, sempre para o dia seguinte). */
async function retry(instructionId: string, paymentAsaasId: string) {
  const p = await db.payment.findUnique({ where: { asaasId: paymentAsaasId } });
  if (!p || p.billingType !== "PIX_AUTOMATICO" || p.status === "RECEIVED" || p.retryCount >= 3) return;
  const next = iso(new Date(Date.parse(`${brtDate()}T12:00:00Z`) + DAY));
  if (Date.parse(next) > Date.parse(iso(p.dueDate)) + 7 * DAY) return;
  if (p.retriedOn === brtDate()) return; // webhook repetido no mesmo dia
  await asaas(`/pix/automatic/paymentInstructions/${instructionId}/retries`, { method: "POST", body: JSON.stringify({ dueDate: next }) });
  await db.payment.update({ where: { id: p.id }, data: { retryCount: { increment: 1 }, retriedOn: brtDate() } });
  await audit({ channel: "ASAAS", action: "PIX_AUTO_NOVA_TENTATIVA", detail: `Cobrança ${p.id}: ${p.retryCount + 1}ª nova tentativa em ${next}` });
}

export async function applyAutoEvent(body: { event?: string; authorization?: { id?: string }; paymentInstruction?: { id?: string; paymentId?: string; authorization?: { id?: string } } }) {
  const ev = body.event ?? "";
  if (ev === "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED" && body.paymentInstruction?.id && body.paymentInstruction.paymentId)
    await retry(body.paymentInstruction.id, body.paymentInstruction.paymentId);
  const authId = body.authorization?.id ?? body.paymentInstruction?.authorization?.id;
  if (!authId) return;
  const a = await db.pixAuthorization.findUnique({ where: { asaasId: authId } });
  if (a) await processAuth(a.id);
}

/** Título cancelado: encerra a autorização no Asaas (se falhar, o cancelamento do título para aqui). */
export async function cancelAuthsOfTitle(titleId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  for (const a of await db.pixAuthorization.findMany({ where: { titleId, status: { in: LIVE } } })) {
    try { await asaas(`/pix/automatic/authorizations/${a.asaasId}`, { method: "DELETE" }); }
    catch (e) { const m = (e as Error).message; if (!/404|not found|n[aã]o encontrad/i.test(m)) return { ok: false, error: m.slice(0, 200) }; }
    await db.pixAuthorization.update({ where: { id: a.id }, data: { status: "CANCELLED", reason: "Título cancelado no sistema", fallbackAt: new Date() } });
  }
  return { ok: true };
}
