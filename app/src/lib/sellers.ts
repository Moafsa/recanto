// Módulo de vendedores/afiliados: vínculo cliente↔vendedor, comissão e repasse diário por PIX (API do Asaas).
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "./db";
import { asaas } from "./asaas";
import { getConfig } from "./config";
import { brl } from "./park";
import { phoneVariants } from "./phone";
import { logActivity } from "./crm";
import { brtDate, brtHour } from "./time";

export const SELLER_COOKIE = "rl_seller";
export const SELLER_COOKIE_DAYS = 60;
export const PIX_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;

type Rule = { mode: string; value: number };
/** Comissão: PERCENT usa centésimos de % (1000 = 10,00%); FIXED usa centavos. */
export function commissionOf(rule: Rule, baseCents: number) {
  const amount = rule.mode === "FIXED" ? rule.value : Math.round((baseCents * rule.value) / 10000);
  const rate = rule.mode === "FIXED" ? brl(rule.value) : `${(rule.value / 100).toLocaleString("pt-BR")}%`;
  return { amountCents: Math.max(0, amount), rate };
}
export const ruleLabel = (mode: string, value: number) => (mode === "FIXED" ? brl(value) : `${(value / 100).toLocaleString("pt-BR")}%`);

export function newSellerCode(name: string) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 10) || "vend";
  return `${base}${Math.random().toString(36).slice(2, 5)}`;
}

/** Resposta dos links /v/CODIGO[/cadastro]: grava o cookie do vendedor (se o código for de um vendedor ativo) e redireciona. */
export async function affiliateRedirect(req: Request, code: string, dest: string) {
  const res = NextResponse.redirect(`${(await getConfig("APP_URL")) || new URL(req.url).origin}${dest}`);
  const ok = /^[a-z0-9]{3,24}$/i.test(code) && (await db.seller.findFirst({ where: { code, active: true }, select: { id: true } }));
  if (ok) res.cookies.set(SELLER_COOKIE, code, { maxAge: SELLER_COOKIE_DAYS * 86400, path: "/", sameSite: "lax", httpOnly: true, secure: true });
  return res;
}

/** Vendedor ativo indicado pelo cookie do link de afiliado (só funciona dentro de uma requisição). */
export async function sellerIdFromCookie(): Promise<string | null> {
  try {
    const code = (await cookies()).get(SELLER_COOKIE)?.value;
    if (!code) return null;
    const s = await db.seller.findFirst({ where: { code, active: true }, select: { id: true } });
    return s?.id ?? null;
  } catch { return null; }
}

/** Primeiro contato vale: só preenche se o cliente ainda não tem vendedor. */
export async function attachSellerFromCookie(target: { userId?: string; leadId?: string }) {
  const sellerId = await sellerIdFromCookie();
  if (!sellerId) return;
  if (target.userId) await db.user.updateMany({ where: { id: target.userId, sellerId: null }, data: { sellerId } });
  if (target.leadId) await db.lead.updateMany({ where: { id: target.leadId, sellerId: null }, data: { sellerId } });
}

/** Vendedor do cliente: o do usuário; senão o do lead com o mesmo telefone/e-mail. */
export async function sellerOfUser(userId: string): Promise<string | null> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { sellerId: true, phone: true, email: true } });
  if (!u) return null;
  if (u.sellerId) return u.sellerId;
  const ors = [u.phone ? { phone: { in: phoneVariants(u.phone) } } : null, u.email ? { email: u.email } : null].filter(Boolean) as object[];
  if (!ors.length) return null;
  const l = await db.lead.findFirst({ where: { sellerId: { not: null }, OR: ors }, select: { sellerId: true }, orderBy: { createdAt: "asc" } });
  return l?.sellerId ?? null;
}

/** Comissão de títulos: entrada paga (sobre o valor TOTAL do título) e renovação paga. Idempotente (1 por pagamento). */
export async function accrueTitleCommissions(titleId: string) {
  const t = await db.title.findUnique({ where: { id: titleId }, include: { payments: true, holder: { select: { id: true, name: true } } } });
  if (!t) return;
  const sellerId = await sellerOfUser(t.holderId);
  for (const p of t.payments) {
    if (p.kind !== "ENTRY" && p.kind !== "RENEWAL") continue;
    const existing = await db.commission.findUnique({ where: { paymentId: p.id } });
    if (p.status === "RECEIVED" && !existing && sellerId) {
      const seller = await db.seller.findUnique({ where: { id: sellerId } });
      if (!seller) continue;
      const base = p.kind === "ENTRY" ? t.totalCents : p.valueCents;
      const c = commissionOf({ mode: seller.titleMode, value: seller.titleValue }, base);
      if (c.amountCents > 0)
        await db.commission.create({ data: { sellerId, kind: p.kind === "ENTRY" ? "TITLE" : "RENEWAL", paymentId: p.id, clientName: t.holder.name, baseCents: base, amountCents: c.amountCents, rate: c.rate } }).catch(() => {});
    } else if (existing && (p.status === "REFUNDED" || p.status === "CANCELLED")) {
      if (existing.status === "PENDING") await db.commission.update({ where: { id: existing.id }, data: { status: "CANCELLED" } });
      else if (existing.status === "PAID") await db.commission.update({ where: { id: existing.id }, data: { status: "REVERSED" } });
    }
  }
}

/** Comissão de diária: vale na entrada registrada na portaria, se o visitante é cliente de algum vendedor. */
export async function accrueDailyCommission(entryId: string, opts: { exact?: boolean; sellerId?: string | null; leadId: string | null; phone: string | null; name: string | null; totalCents: number }) {
  let sellerId: string | null = opts.sellerId ?? null;
  if (opts.exact && !sellerId) return;
  if (!sellerId && opts.leadId) sellerId = (await db.lead.findUnique({ where: { id: opts.leadId }, select: { sellerId: true } }))?.sellerId ?? null;
  if (!sellerId && opts.phone) sellerId = (await db.user.findFirst({ where: { phone: { in: phoneVariants(opts.phone) }, sellerId: { not: null } }, select: { sellerId: true } }))?.sellerId ?? null;
  if (!sellerId || opts.totalCents <= 0) return;
  const seller = await db.seller.findUnique({ where: { id: sellerId } });
  if (!seller) return;
  const c = commissionOf({ mode: seller.dailyMode, value: seller.dailyValue }, opts.totalCents);
  if (c.amountCents > 0)
    await db.commission.create({ data: { sellerId, kind: "DAILY", entryId, clientName: opts.name, baseCents: opts.totalCents, amountCents: c.amountCents, rate: c.rate } }).catch(() => {});
}

/**
 * Grupo quitado ou encerrado pelo administrador: comissão de diária sobre o que ENTROU, tirando a rolha
 * (uma por grupo; entryId "group:ID" evita duplicar e permite recalcular enquanto não foi repassada).
 */
export async function accrueGroupCommission(groupId: string) {
  const { totals } = await import("./groups");
  const g = await db.group.findUnique({ where: { id: groupId }, include: { members: true, payments: { where: { status: "PAID" } } } });
  if (!g?.sellerId) return;
  const seller = await db.seller.findUnique({ where: { id: g.sellerId } });
  if (!seller) return;
  const t = totals(g, g.members), received = Math.min(g.payments.reduce((s, p) => s + p.cents, 0), t.totalCents);
  const base = Math.max(0, received - t.corkageCents); // o que entrou cobre a rolha primeiro; rolha não comissiona
  const c = commissionOf({ mode: seller.dailyMode, value: seller.dailyValue }, base);
  const amountCents = Math.min(c.amountCents, base), entryId = `group:${g.id}`;
  const data = { baseCents: base, amountCents, rate: c.rate };
  const had = await db.commission.findUnique({ where: { entryId } });
  if (had) { if (had.status === "PENDING" || had.status === "CANCELLED") await db.commission.update({ where: { id: had.id }, data: { ...data, status: amountCents > 0 ? "PENDING" : "CANCELLED" } }); return; }
  if (amountCents > 0) await db.commission.create({ data: { sellerId: seller.id, kind: "DAILY", entryId, clientName: `Grupo ${g.name}`, ...data } }).catch(() => {});
}
export async function cancelGroupCommission(groupId: string) {
  const c = await db.commission.findUnique({ where: { entryId: `group:${groupId}` } });
  if (!c) return;
  if (c.status === "PENDING") await db.commission.update({ where: { id: c.id }, data: { status: "CANCELLED" } });
  else if (c.status === "PAID") await db.commission.update({ where: { id: c.id }, data: { status: "REVERSED" } });
}

/* ───────── repasse por PIX (Asaas /transfers) ───────── */

const SET = (k: string) => db.setting.findUnique({ where: { key: k } }).then((r) => r?.value ?? "");
export const payoutEnabled = async () => (await SET("seller:payout:enabled")) === "true";
export const payoutHour = async () => Number(await SET("seller:payout:hour")) || 20;
export async function setPayoutSettings(enabled: boolean, hour: number) {
  for (const [key, value] of [["seller:payout:enabled", String(enabled)], ["seller:payout:hour", String(hour)]])
    await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

/** Envia um PIX com tudo o que está pendente do vendedor. Em dúvida (sem resposta do Asaas) NÃO devolve as comissões: evita pagar duas vezes. */
export async function payoutSeller(sellerId: string): Promise<{ ok: boolean; message: string; amountCents?: number }> {
  const seller = await db.seller.findUnique({ where: { id: sellerId } });
  if (!seller) return { ok: false, message: "Vendedor não encontrado" };
  if (!seller.pixKey || !seller.pixKeyType) return { ok: false, message: `${seller.name}: sem chave PIX cadastrada` };
  if (!(await getConfig("ASAAS_API_KEY"))) return { ok: false, message: "Chave do Asaas não configurada (Admin → Integrações)" };
  if (seller.isPlatform) await (await import("./platform")).syncPlatformFees(); // não paga taxa de algo que foi estornado
  const pending = await db.commission.findMany({ where: { sellerId, status: "PENDING" } });
  const total = pending.reduce((a, c) => a + c.amountCents, 0);
  if (total < 1) return { ok: true, message: `${seller.name}: nada a pagar`, amountCents: 0 };

  // reserva as comissões ANTES de chamar o Asaas (se o processo cair no meio, elas não são pagas de novo)
  const payout = await db.payout.create({ data: { sellerId, amountCents: total, pixKey: seller.pixKey } });
  const claim = await db.commission.updateMany({ where: { id: { in: pending.map((c) => c.id) }, status: "PENDING" }, data: { status: "PAYING", payoutId: payout.id } });
  if (claim.count !== pending.length) {
    // outra execução pegou parte delas: desfaz e deixa para a próxima rodada
    await db.commission.updateMany({ where: { payoutId: payout.id }, data: { status: "PENDING", payoutId: null } });
    await db.payout.update({ where: { id: payout.id }, data: { status: "FAILED", error: "Concorrência: tentará de novo" } });
    return { ok: false, message: `${seller.name}: repasse já em andamento` };
  }
  try {
    const r = await asaas<{ id?: string; status?: string }>("/transfers", {
      method: "POST",
      body: JSON.stringify({ value: total / 100, pixAddressKey: seller.pixKey, pixAddressKeyType: seller.pixKeyType, operationType: "PIX", description: `${seller.isPlatform ? "Taxa da plataforma" : "Comissão"} Recanto da Lagoa ${brtDate()}`, externalReference: payout.id }),
    });
    // criar a transferência NÃO é pagar: ela pode ficar aguardando autorização/saldo. Só vira "pago" quando o Asaas confirmar (DONE).
    await db.payout.update({ where: { id: payout.id }, data: { status: "AWAITING", asaasId: r.id ?? null } });
    const final = r.status ? await settlePayout(payout.id, r.status) : "AWAITING";
    return { ok: final !== "FAILED", message: final === "SENT" ? `${seller.name}: PIX de ${brl(total)} pago` : final === "FAILED" ? `${seller.name}: o Asaas não concluiu o PIX (${r.status})` : `${seller.name}: PIX de ${brl(total)} criado no Asaas, AINDA NÃO PAGO. Se o Asaas pedir autorização (código), confirme lá.`, amountCents: total };
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 500);
    const definite = /^Asaas 4\d\d/.test(msg); // recusa clara do Asaas (chave inválida, saldo, etc.): nada foi enviado
    if (definite) {
      await db.commission.updateMany({ where: { payoutId: payout.id }, data: { status: "PENDING", payoutId: null } });
      await db.payout.update({ where: { id: payout.id }, data: { status: "FAILED", error: msg } });
      return { ok: false, message: `${seller.name}: o Asaas recusou o PIX (${msg})` };
    }
    await db.payout.update({ where: { id: payout.id }, data: { status: "UNKNOWN", error: msg } });
    return { ok: false, message: `${seller.name}: sem resposta do Asaas. Confira lá antes de reenviar (repasse ${payout.id.slice(-6)})` };
  }
}

const NO_REASON = "O Asaas não concluiu a transferência (as comissões voltaram a pagar)";
const failText = (r: string) => `Asaas: ${r.slice(0, 300)} (as comissões voltaram a pagar)`;

/** Aplica a situação informada pelo Asaas a um repasse em aberto: DONE = pago; FAILED/CANCELLED = não saiu (volta a pagar); o resto = aguardando. */
export async function settlePayout(payoutId: string, asaasStatus: string, reason?: string | null): Promise<"SENT" | "FAILED" | "AWAITING"> {
  if (asaasStatus === "DONE") {
    await db.commission.updateMany({ where: { payoutId, status: "PAYING" }, data: { status: "PAID" } });
    await db.payout.update({ where: { id: payoutId }, data: { status: "SENT", error: null } });
    return "SENT";
  }
  if (asaasStatus === "FAILED" || asaasStatus === "CANCELLED") {
    await db.commission.updateMany({ where: { payoutId }, data: { status: "PENDING", payoutId: null } });
    await db.payout.update({ where: { id: payoutId }, data: { status: "FAILED", error: reason ? failText(reason) : asaasStatus === "CANCELLED" ? "Cancelado no Asaas (as comissões voltaram a pagar)" : NO_REASON } });
    return "FAILED";
  }
  return "AWAITING";
}

/** Consulta no Asaas os repasses aguardando (não depende do webhook). Só leitura no Asaas. */
export async function syncPayouts() {
  const open = await db.payout.findMany({ where: { status: "AWAITING", asaasId: { not: null } }, take: 30 });
  for (const p of open) {
    const t = await asaas<Record<string, unknown> & { status?: string }>(`/transfers/${p.asaasId}`).catch((e) => { console.warn("[repasse-sync]", p.id, String((e as Error).message).slice(0, 200)); return null; });
    // só os campos de situação (nada de chave, conta ou documento): ajuda a ver por que uma transferência não sai
    if (t) console.log("[repasse-sync]", p.id, JSON.stringify(Object.fromEntries(["status", "authorized", "scheduleDate", "effectiveDate", "confirmedDate", "failReason", "operationType"].map((k) => [k, t[k] ?? null]))));
    if (t?.status) await settlePayout(p.id, t.status, typeof t.failReason === "string" ? t.failReason : null);
  }
  // falhas recentes sem motivo (o aviso nem sempre traz): consulta o Asaas uma vez para registrar o porquê
  const noReason = await db.payout.findMany({ where: { status: "FAILED", asaasId: { not: null }, error: NO_REASON, createdAt: { gt: new Date(Date.now() - 2 * 86400000) } }, take: 5 });
  for (const p of noReason) {
    const t = await asaas<Record<string, unknown>>(`/transfers/${p.asaasId}`).catch(() => null);
    if (!t) continue;
    console.log("[repasse-sync] falha", p.id, JSON.stringify(Object.fromEntries(["status", "authorized", "failReason", "refusalReason", "effectiveDate"].map((k) => [k, t[k] ?? null]))));
    const r = [t.failReason, t.refusalReason].find((x) => typeof x === "string" && x) as string | undefined;
    await db.payout.update({ where: { id: p.id }, data: { error: r ? failText(r) : "O Asaas não concluiu a transferência e não informou o motivo (as comissões voltaram a pagar)" } });
  }
}

export async function payoutAll() {
  await (await import("./platform")).syncPlatformFees().catch((e) => console.error("[plataforma]", e));
  const ids = await db.commission.groupBy({ by: ["sellerId"], where: { status: "PENDING" } });
  const out: string[] = [];
  for (const { sellerId } of ids) out.push((await payoutSeller(sellerId)).message);
  return out;
}

/** Resolve um repasse "sem resposta" depois de conferir no Asaas: pago (comissões ficam PAID) ou não enviado (voltam a pendente). */
export async function resolvePayout(payoutId: string, sent: boolean) {
  const p = await db.payout.findUnique({ where: { id: payoutId } });
  if (!p || p.status !== "UNKNOWN") return false;
  if (sent) { await db.commission.updateMany({ where: { payoutId }, data: { status: "PAID" } }); await db.payout.update({ where: { id: payoutId }, data: { status: "SENT" } }); }
  else { await db.commission.updateMany({ where: { payoutId }, data: { status: "PENDING", payoutId: null } }); await db.payout.update({ where: { id: payoutId }, data: { status: "FAILED", error: "Marcado como não enviado" } }); }
  return true;
}

/** Webhook de transferência do Asaas: falhou/cancelou depois de aceita → comissões voltam a pendente. */
export async function applyTransferWebhook(event: string, transfer: { id?: string; externalReference?: string; failReason?: string | null }) {
  const st = event === "TRANSFER_DONE" ? "DONE" : event === "TRANSFER_FAILED" ? "FAILED" : event === "TRANSFER_CANCELLED" ? "CANCELLED" : null;
  if (!st) return;
  const mp = await db.manualPix.findFirst({ where: { OR: [transfer.id ? { asaasId: transfer.id } : { id: "§" }, transfer.externalReference ? { id: transfer.externalReference } : { id: "§" }] } });
  if (mp) { await (await import("./manual-pix")).settleManualPix(mp.id, st, transfer.failReason); return; }
  const p = await db.payout.findFirst({ where: { OR: [transfer.id ? { asaasId: transfer.id } : { id: "§" }, transfer.externalReference ? { id: transfer.externalReference } : { id: "§" }] } });
  if (!p || p.status === "FAILED") return;
  if (st !== "DONE") await db.commission.updateMany({ where: { payoutId: p.id, status: "PAID" }, data: { status: "PAYING" } }); // falhou depois de marcado pago
  console.log("[repasse-webhook]", p.id, event, String(transfer.failReason ?? ""));
  await settlePayout(p.id, st, transfer.failReason);
}

/** Chamado pelo agendador a cada minuto: uma vez por dia, depois do horário configurado e só se o repasse automático estiver ligado. */
export async function dailyPayoutJob() {
  if (!(await payoutEnabled()) || brtHour(new Date()) < (await payoutHour())) return;
  const today = brtDate(new Date());
  if ((await SET("seller:payout:last")) === today) return;
  await db.setting.upsert({ where: { key: "seller:payout:last" }, update: { value: today }, create: { key: "seller:payout:last", value: today } });
  console.log("[repasse-vendedores]", today, JSON.stringify(await payoutAll()));
}

/* ───────── link de acesso do vendedor (sem senha, somente leitura) ───────── */
const secret = () => process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me";
const sig = (p: string) => createHmac("sha256", secret()).update("vend:" + p).digest("base64url").slice(0, 24);
export function makeSellerToken(id: string, ver: number) {
  const p = `S:${id}:${ver}`;
  return `${Buffer.from(p).toString("base64url")}.${sig(p)}`;
}
/** Confere assinatura e versão; devolve o vendedor (ativo ou não: ele ainda vê o que tem a receber). */
export async function resolveSellerToken(token: string) {
  const [a, s] = (token || "").split(".");
  if (!a || !s) return null;
  let p = ""; try { p = Buffer.from(a, "base64url").toString("utf8"); } catch { return null; }
  const want = sig(p);
  if (want.length !== s.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  const m = /^S:([\w-]+):(\d{1,6})$/.exec(p);
  if (!m) return null;
  const seller = await db.seller.findUnique({ where: { id: m[1] } });
  return seller && seller.linkVer === Number(m[2]) ? seller : null;
}
export async function sellerAccessUrl(id: string, rotate = false) {
  const base = ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
  const s = rotate ? await db.seller.update({ where: { id }, data: { linkVer: { increment: 1 } } }) : await db.seller.findUnique({ where: { id } });
  return s ? `${base}/vendedor/${makeSellerToken(s.id, s.linkVer)}` : null;
}

/** Conta (role SELLER) usada pelo vendedor para entrar no admin; criada na primeira necessidade (tarefa delegada ou primeiro acesso). */
export async function ensureSellerUser(seller: { id: string; name: string; userId: string | null }) {
  if (seller.userId) return seller.userId;
  const u = await db.user.create({ data: { name: seller.name, role: "SELLER" } }); // sem telefone/e-mail: não se mistura com cadastro de sócio
  await db.seller.update({ where: { id: seller.id }, data: { userId: u.id } });
  return u.id;
}

/** Vendedor pega um lead do pool (atômico: quem chega primeiro leva). Para ADMIN/STAFF não faz nada. */
export async function claimLead(me: { id: string; role: string; name: string | null; sellerId: string | null }, leadId: string): Promise<{ ok: true; claimed: boolean } | { ok: false; error: string; status: number }> {
  if (me.role !== "SELLER" || !me.sellerId) return { ok: true, claimed: false };
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead) return { ok: false, error: "Lead não encontrado", status: 404 };
  if (lead.sellerId === me.sellerId) return { ok: true, claimed: false };
  if (lead.sellerId) return { ok: false, error: "Este cliente já é de outro vendedor.", status: 409 };
  const r = await db.lead.updateMany({ where: { id: leadId, sellerId: null }, data: { sellerId: me.sellerId } });
  if (r.count === 0) return { ok: false, error: "Este lead acabou de ser pego por outro vendedor.", status: 409 };
  // o cadastro (login) com o mesmo telefone/e-mail também fica dele, para a comissão das compras futuras
  const ors = [lead.phone ? { phone: { in: phoneVariants(lead.phone) } } : null, lead.email ? { email: lead.email.toLowerCase() } : null].filter(Boolean) as object[];
  if (ors.length) await db.user.updateMany({ where: { sellerId: null, role: "MEMBER", OR: ors }, data: { sellerId: me.sellerId } });
  await logActivity(leadId, "SYSTEM", `Lead pego pelo vendedor ${me.name ?? ""}.`.replace(" .", "."), me.id);
  return { ok: true, claimed: true };
}

/** Fatura avulsa paga: comissão pela regra de DIÁRIA do vendedor, sobre o valor sem a rolha (nunca maior que ele). */
export async function accrueExtraCommission(extraId: string) {
  const x = await db.extraInvoice.findUnique({ where: { id: extraId } });
  if (!x?.sellerId || x.valueCents <= 0) return;
  const seller = await db.seller.findUnique({ where: { id: x.sellerId } });
  if (!seller) return;
  const c = commissionOf({ mode: seller.dailyMode, value: seller.dailyValue }, x.valueCents);
  const amountCents = Math.min(c.amountCents, x.valueCents);
  if (amountCents > 0)
    await db.commission.create({ data: { sellerId: seller.id, kind: "EXTRA", entryId: `extra:${x.id}`, clientName: `${x.name}: ${x.description}`.slice(0, 120), baseCents: x.valueCents, amountCents, rate: c.rate } }).catch(() => {});
}
export async function cancelExtraCommission(extraId: string) {
  const c = await db.commission.findUnique({ where: { entryId: `extra:${extraId}` } });
  if (!c) return;
  if (c.status === "PENDING") await db.commission.update({ where: { id: c.id }, data: { status: "CANCELLED" } });
  else if (c.status === "PAID") await db.commission.update({ where: { id: c.id }, data: { status: "REVERSED" } });
}
