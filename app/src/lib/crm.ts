import { taskWhere, chatMineWhere } from "./seller-scope";
// Camada de dados do CRM: indicadores do painel, valor de negócio e linha do tempo dos leads.
import { db, promoSlots } from "./db";
import { TITLE_PLAN } from "./park";
import { brtDate } from "./time";
import { depState } from "./rules";
import { EPISODE_GAP_MS } from "./episodes";

export const STAGES = ["NEW", "CONTACTED", "NEGOTIATING", "WON", "LOST"] as const;
export type Stage = (typeof STAGES)[number];

/** Valor estimado do negócio: o informado no lead ou, para título, o preço promocional. */
export const leadValue = (l: { valueCents: number | null; interest: string | null }) =>
  l.valueCents ?? (l.interest === "TITULO" ? TITLE_PLAN.promoCents : 0);

export const logActivity = (leadId: string, kind: "NOTE" | "STATUS" | "SYSTEM" | "EDIT", text: string, authorId?: string | null) =>
  db.leadActivity.create({ data: { leadId, kind, text: text.slice(0, 2000), authorId: authorId ?? null } });

const DAY = 86400000;
const pct = (cur: number, prev: number) => (prev === 0 ? (cur === 0 ? 0 : null) : ((cur - prev) / prev) * 100);

export type Delta = number | null; // % vs. período anterior (null = sem base de comparação)

export async function dashboard(days: number) {
  const now = new Date();
  const startCur = new Date(now.getTime() - days * DAY);
  const startPrev = new Date(startCur.getTime() - days * DAY);
  const inCur = (d: Date) => d >= startCur;

  const [leads, msgs, paid, titles, wonCur, wonPrev, tasks, overdue, overdueSum, pendingSum, activeTitles, slots, recentLeads, recentPaid, recentAudit] = await Promise.all([
    db.lead.findMany({ where: { createdAt: { gte: startPrev } }, select: { createdAt: true, source: true, interest: true, status: true } }),
    db.chatMessage.findMany({ where: { role: "user", createdAt: { gte: startPrev } }, select: { sessionId: true, createdAt: true, session: { select: { channel: true } } } }),
    db.payment.findMany({ where: { status: "RECEIVED", paidAt: { gte: startPrev } }, select: { valueCents: true, paidAt: true } }),
    db.title.findMany({ where: { OR: [{ createdAt: { gte: startPrev } }, { activatedAt: { gte: startPrev } }], status: { not: "CANCELLED" } }, select: { createdAt: true, activatedAt: true } }),
    db.lead.count({ where: { status: "WON", updatedAt: { gte: startCur } } }),
    db.lead.count({ where: { status: "WON", updatedAt: { gte: startPrev, lt: startCur } } }),
    db.task.findMany({ where: { doneAt: null }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], take: 8, include: { lead: { select: { id: true, name: true, phone: true } } } }),
    db.payment.findMany({ where: { status: "OVERDUE" }, orderBy: { dueDate: "asc" }, take: 6, include: { title: { include: { holder: true } } } }),
    db.payment.aggregate({ where: { status: "OVERDUE" }, _sum: { valueCents: true }, _count: true }),
    db.payment.aggregate({ where: { status: "PENDING" }, _sum: { valueCents: true }, _count: true }),
    db.title.findMany({ where: { status: "ACTIVE" }, include: { dependents: true } }),
    promoSlots(),
    db.lead.findMany({ orderBy: { createdAt: "desc" }, take: 6 }),
    db.payment.findMany({ where: { status: "RECEIVED" }, orderBy: { paidAt: "desc" }, take: 5, include: { title: { include: { holder: true } } } }),
    db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);

  // ---- séries diárias (horário de Brasília) ----
  const labels: string[] = [];
  for (let i = days - 1; i >= 0; i--) labels.push(brtDate(new Date(now.getTime() - i * DAY)));
  const idx = new Map(labels.map((l, i) => [l, i]));
  const zeros = () => labels.map(() => 0);
  const leadSeries = { whatsapp: zeros(), site: zeros(), outros: zeros() };
  const leadsCur = leads.filter((l) => inCur(l.createdAt));
  for (const l of leadsCur) {
    const i = idx.get(brtDate(l.createdAt)); if (i === undefined) continue;
    (l.source === "WHATSAPP" ? leadSeries.whatsapp : l.source === "SITE" || l.source === "CHAT" ? leadSeries.site : leadSeries.outros)[i]++;
  }
  const revenue = zeros();
  for (const p of paid) { if (!p.paidAt || !inCur(p.paidAt)) continue; const i = idx.get(brtDate(p.paidAt)); if (i !== undefined) revenue[i] += p.valueCents; }
  const leadTotals = labels.map((_, i) => leadSeries.whatsapp[i] + leadSeries.site[i] + leadSeries.outros[i]);

  // ---- conversas: ATENDIMENTOS (cliente que volta depois de 6 h conta como novo atendimento) ----
  const sorted = [...msgs].sort((x, y) => (x.sessionId === y.sessionId ? x.createdAt.getTime() - y.createdAt.getTime() : x.sessionId < y.sessionId ? -1 : 1));
  const sessCur = { size: 0 }, sessPrev = { size: 0 };
  const convByChannel: Record<string, { size: number }> = {};
  const convDaily = zeros();
  let prevSession = "", prevAt = 0;
  for (const m of sorted) {
    const t = m.createdAt.getTime();
    if (m.sessionId !== prevSession || t - prevAt > EPISODE_GAP_MS) {
      if (inCur(m.createdAt)) {
        sessCur.size++; (convByChannel[m.session.channel] ??= { size: 0 }).size++;
        const i = idx.get(brtDate(m.createdAt)); if (i !== undefined) convDaily[i]++;
      } else sessPrev.size++;
    }
    prevSession = m.sessionId; prevAt = t;
  }

  // ---- funil (leads criados no período, por estágio atingido) ----
  const rank: Record<string, number> = { NEW: 0, CONTACTED: 1, NEGOTIATING: 2, WON: 3, LOST: -1 };
  const total = leadsCur.length;
  const reached = (min: number) => leadsCur.filter((l) => rank[l.status] >= min).length;
  const funnel = [
    { key: "NEW", label: "Leads", value: total },
    { key: "CONTACTED", label: "Contatados", value: reached(1) },
    { key: "NEGOTIATING", label: "Em negociação", value: reached(2) },
    { key: "WON", label: "Fechados", value: reached(3) },
  ];
  const lost = leadsCur.filter((l) => l.status === "LOST").length;

  // ---- interesse e origem ----
  const count = <T,>(rows: T[], key: (r: T) => string) => rows.reduce<Record<string, number>>((m, r) => { const k = key(r); m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const byInterest = count(leadsCur, (l) => l.interest ?? "OUTRO");
  const bySource = count(leadsCur, (l) => l.source);

  // ---- KPIs ----
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const recCur = sum(paid.filter((p) => p.paidAt && inCur(p.paidAt)).map((p) => p.valueCents));
  const recPrev = sum(paid.filter((p) => p.paidAt && !inCur(p.paidAt)).map((p) => p.valueCents));
  const leadsPrev = leads.length - leadsCur.length;
  const activatedCur = titles.filter((t) => t.activatedAt && inCur(t.activatedAt)).length;
  const activatedPrev = titles.filter((t) => t.activatedAt && !inCur(t.activatedAt) && t.activatedAt >= startPrev).length;
  const conv = total ? (wonCur / total) * 100 : 0;
  const convPrev = leadsPrev ? (wonPrev / leadsPrev) * 100 : 0;
  const people = activeTitles.reduce((s, t) => s + 1 + t.dependents.filter((d) => !depState(d).blocked).length, 0);

  // ---- atividade recente (mistura de eventos) ----
  type Ev = { at: Date; kind: "lead" | "paid" | "audit"; text: string; href?: string };
  const events: Ev[] = [
    ...recentLeads.map((l) => ({ at: l.createdAt, kind: "lead" as const, text: `Novo lead: ${l.name || l.phone || "sem nome"}`, href: `/admin/pipeline?lead=${l.id}` })),
    ...recentPaid.filter((p) => p.paidAt).map((p) => ({ at: p.paidAt as Date, kind: "paid" as const, text: `Pagamento recebido de ${p.title.holder.name || p.title.holder.phone || "sócio"}`, href: "/admin/cobrancas" })),
    ...recentAudit.map((a) => ({ at: a.createdAt, kind: "audit" as const, text: `${a.action.replace(/_/g, " ").toLowerCase()}: ${a.detail}`.slice(0, 120) })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 10);

  return {
    days, labels,
    kpi: {
      leads: { value: total, delta: pct(total, leadsPrev) as Delta, spark: leadTotals },
      conversas: { value: sessCur.size, delta: pct(sessCur.size, sessPrev.size) as Delta, spark: convDaily },
      vendas: { value: activatedCur, delta: pct(activatedCur, activatedPrev) as Delta },
      recebido: { value: recCur, delta: pct(recCur, recPrev) as Delta, spark: revenue },
      conversao: { value: conv, delta: pct(conv, convPrev) as Delta },
      aReceber: { value: pendingSum._sum.valueCents ?? 0, count: pendingSum._count },
      vencido: { value: overdueSum._sum.valueCents ?? 0, count: overdueSum._count },
      acesso: { titulos: activeTitles.length, pessoas: people },
    },
    leadSeries, revenue,
    convByChannel: Object.fromEntries(Object.entries(convByChannel).map(([k, v]) => [k, v.size])),
    funnel, lost, byInterest, bySource, slots,
    tasks: tasks.map((t) => ({ id: t.id, text: t.text, dueAt: t.dueAt, lead: t.lead })),
    overdue: overdue.map((p) => ({ id: p.id, who: p.title.holder.name || p.title.holder.phone || "Sócio", phone: p.title.holder.phone, valueCents: p.valueCents, dueDate: p.dueDate, title: p.title.code ?? String(p.title.number).padStart(3, "0") })),
    events,
  };
}
export type Dash = Awaited<ReturnType<typeof dashboard>>;

/** Contadores do menu: conversas que precisam de gente (cliente escreveu e ninguém viu) e tarefas vencidas. */
export async function badgeCounts(me?: import("./session").SessionUser) {
  const now = new Date();
  const [tasks, sessions] = await Promise.all([
    db.task.count({ where: { doneAt: null, dueAt: { lte: now }, ...(me ? taskWhere(me) : {}) } }),
    db.chatSession.findMany({
      where: { AND: [{ updatedAt: { gt: new Date(now.getTime() - 14 * DAY) }, OR: [{ humanTakeover: true }, { lead: { is: { status: "NEGOTIATING", notes: { startsWith: "Escalado" } } } }] }, me ? chatMineWhere(me) : {}] },
      select: { adminSeenAt: true, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { role: true, createdAt: true } } },
    }),
  ]);
  const inbox = sessions.filter((s) => { const m = s.messages[0]; return m && m.role === "user" && (!s.adminSeenAt || s.adminSeenAt < m.createdAt); }).length;
  return { inbox, tasks };
}
