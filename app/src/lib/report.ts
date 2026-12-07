// Resumo diário para o dono: contatos, leads, títulos fechados e o que falta fechar.
import { db, promoSlots } from "./db";
import { brl, PARK } from "./park";
import { brtDate, dayRange, fmtBrt } from "./time";
import { corkageReport } from "./extras";
import { openGroups } from "./group-pay";
import { getConfig } from "./config";
import { renderEmail, sendMail, smtpConfigured } from "./mail";
import { conextbotConfigured, sendText } from "./conextbot";
import { normalizePhone } from "./phone";
import { sellerOfUser } from "./sellers";

const OPEN = ["NEW", "CONTACTED", "NEGOTIATING"];

export async function reportStats(date = brtDate()) {
  const { start, end } = dayRange(date);
  const day = { gte: start, lt: end };
  const [active, created, leadsNew, leadsWon, leadsEsc, leadsOpen, titlesNew, titlesAct, titlesPend, titlesActive, titlesOver, recToday, overdue, takeovers, slots] = await Promise.all([
    db.chatSession.findMany({ where: { messages: { some: { role: "user", createdAt: day } } }, select: { channel: true } }),
    db.chatSession.findMany({ where: { createdAt: day }, select: { channel: true } }),
    db.lead.findMany({ where: { createdAt: day }, select: { source: true, interest: true } }),
    db.lead.count({ where: { status: "WON", updatedAt: day } }),
    db.lead.count({ where: { status: "NEGOTIATING", updatedAt: day } }),
    db.lead.groupBy({ by: ["status"], where: { status: { in: OPEN } }, _count: true }),
    db.title.count({ where: { createdAt: day, status: { not: "CANCELLED" } } }),
    db.title.count({ where: { activatedAt: day } }),
    db.title.count({ where: { status: "PENDING" } }),
    db.title.count({ where: { status: "ACTIVE" } }),
    db.title.count({ where: { status: "OVERDUE" } }),
    db.payment.aggregate({ where: { status: "RECEIVED", paidAt: day }, _count: true, _sum: { valueCents: true } }),
    db.payment.aggregate({ where: { status: "OVERDUE" }, _count: true, _sum: { valueCents: true } }),
    db.chatSession.count({ where: { humanTakeover: true, updatedAt: day } }),
    promoSlots(),
  ]);
  const by = (rows: { channel: string }[]) => ({ SITE: rows.filter((r) => r.channel === "SITE").length, WHATSAPP: rows.filter((r) => r.channel === "WHATSAPP").length, PAINEL: rows.filter((r) => r.channel === "PAINEL").length });
  const openBy = Object.fromEntries(leadsOpen.map((g) => [g.status, g._count])) as Record<string, number>;
  const rolha = await corkageReport(date);
  const late = (await openGroups(date)).filter((g) => g.overdue);
  return {
    date,
    gruposPendentes: { quantidade: late.length, saldo: brl(late.reduce((s, g) => s + g.balanceCents, 0)), nomes: late.slice(0, 5).map((g) => g.name).join(", ") },
    rolhas: { quantidade: rolha.count, recebido: brl(rolha.receivedCents), aReceber: brl(rolha.pendingCents) },
    conversas: { total: active.length, ...by(active) },
    novosContatos: { total: created.length, ...by(created) },
    leadsNovos: leadsNew.length,
    leadsPorInteresse: leadsNew.reduce<Record<string, number>>((m, l) => ((m[l.interest ?? "OUTRO"] = (m[l.interest ?? "OUTRO"] ?? 0) + 1), m), {}),
    fechadosHoje: { titulosAtivados: titlesAct, leadsFechados: leadsWon },
    escaladosParaLeo: leadsEsc,
    atendimentoHumano: takeovers,
    emAberto: { novos: openBy.NEW ?? 0, contatados: openBy.CONTACTED ?? 0, negociando: openBy.NEGOTIATING ?? 0, total: (openBy.NEW ?? 0) + (openBy.CONTACTED ?? 0) + (openBy.NEGOTIATING ?? 0) },
    titulos: { novosHoje: titlesNew, aguardandoEntrada: titlesPend, ativos: titlesActive, emAtraso: titlesOver, vagasPromo: `${slots.left} de ${slots.limit}` },
    financeiro: { recebidoHoje: brl(recToday._sum.valueCents ?? 0), pagamentosHoje: recToday._count, vencidoTotal: brl(overdue._sum.valueCents ?? 0), parcelasVencidas: overdue._count },
  };
}
export type Stats = Awaited<ReturnType<typeof reportStats>>;

const dm = (date: string) => fmtBrt(new Date(`${date}T12:00:00-03:00`));

export function reportText(s: Stats) {
  return [
    `📊 *Resumo do dia · ${dm(s.date)}*`,
    "",
    `💬 *Contatos:* ${s.conversas.total} conversa(s) hoje (${s.conversas.WHATSAPP} WhatsApp, ${s.conversas.SITE} site, ${s.conversas.PAINEL} painel do sócio) — ${s.novosContatos.total} nova(s)`,
    `🧲 *Leads novos:* ${s.leadsNovos}`,
    `✅ *Fechou hoje:* ${s.fechadosHoje.titulosAtivados} título(s) ativado(s) · ${s.fechadosHoje.leadsFechados} lead(s) marcado(s) como fechado`,
    `⏳ *Falta fechar:* ${s.emAberto.total} lead(s) em aberto (${s.emAberto.novos} novos, ${s.emAberto.contatados} contatados, ${s.emAberto.negociando} em negociação) · ${s.titulos.aguardandoEntrada} título(s) aguardando entrada`,
    `🙋 *Encaminhados para atendimento hoje:* ${s.escaladosParaLeo}`,
    "",
    `🎫 *Títulos:* ${s.titulos.ativos} ativos · ${s.titulos.emAtraso} em atraso · vagas do lote promocional: ${s.titulos.vagasPromo}`,
    `💰 *Recebido hoje:* ${s.financeiro.recebidoHoje} (${s.financeiro.pagamentosHoje} pagamento(s)) · *Vencido no total:* ${s.financeiro.vencidoTotal} (${s.financeiro.parcelasVencidas} parcela(s))`,
    `🍾 *Taxas de rolha do dia:* ${s.rolhas.quantidade} · recebido ${s.rolhas.recebido} · a receber ${s.rolhas.aReceber}`,
    ...(s.gruposPendentes.quantidade ? [`⚠️ *Grupos com saldo após a visita:* ${s.gruposPendentes.quantidade} (${s.gruposPendentes.saldo}): ${s.gruposPendentes.nomes}`] : []),
  ].join("\n");
}

export async function reportEmail(s: Stats) {
  const card = (label: string, value: string, sub = "") =>
    `<td width="50%" valign="top" style="padding:6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f7fc;border-radius:14px"><tr><td style="padding:16px 18px"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6b7f92;font-weight:700">${label}</div><div style="font-size:28px;line-height:1.2;color:#0b3a6b;font-weight:700;margin-top:4px">${value}</div>${sub ? `<div style="font-size:12.5px;color:#6b7f92;margin-top:4px">${sub}</div>` : ""}</td></tr></table></td>`;
  const grid = (a: string, b: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${a}${b}</tr></table>`;
  const body = `<p>Aqui está o movimento de hoje no ${PARK.name}.</p>
${grid(card("Conversas hoje", String(s.conversas.total), `${s.conversas.WHATSAPP} WhatsApp · ${s.conversas.SITE} site · ${s.conversas.PAINEL} painel`), card("Leads novos", String(s.leadsNovos), `${s.novosContatos.total} contato(s) novo(s)`))}
${grid(card("Fechou hoje", String(s.fechadosHoje.titulosAtivados), `título(s) ativado(s) · ${s.fechadosHoje.leadsFechados} lead(s) fechado(s)`), card("Falta fechar", String(s.emAberto.total), `${s.emAberto.novos} novos · ${s.emAberto.contatados} contatados · ${s.emAberto.negociando} negociando`))}
${grid(card("Aguardando entrada", String(s.titulos.aguardandoEntrada), "títulos reservados sem pagamento"), card("Para atendimento", String(s.escaladosParaLeo), "hoje"))}
${grid(card("Recebido hoje", s.financeiro.recebidoHoje, `${s.financeiro.pagamentosHoje} pagamento(s)`), card("Vencido no total", s.financeiro.vencidoTotal, `${s.financeiro.parcelasVencidas} parcela(s)`))}
<p style="margin:18px 0 0;font-size:14px;color:#6b7f92">Títulos ativos: <b>${s.titulos.ativos}</b> · em atraso: <b>${s.titulos.emAtraso}</b> · vagas do lote promocional: <b>${s.titulos.vagasPromo}</b></p>
<p style="margin:8px 0 0;font-size:14px;color:#6b7f92">Taxas de rolha do dia: <b>${s.rolhas.quantidade}</b> · recebido <b>${s.rolhas.recebido}</b> · a receber <b>${s.rolhas.aReceber}</b></p>${s.gruposPendentes.quantidade ? `\n<p style="margin:8px 0 0;font-size:14px;color:#a15c00">Grupos com saldo após a visita: <b>${s.gruposPendentes.quantidade}</b> (${s.gruposPendentes.saldo}). Veja em Grupos de visitação.</p>` : ""}`;
  return renderEmail({ title: `Resumo do dia · ${dm(s.date)}`, preheader: `${s.conversas.total} conversas, ${s.fechadosHoje.titulosAtivados} título(s) fechado(s), ${s.emAberto.total} em aberto.`, body });
}

const list = (v: string) => v.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

/** Envia o resumo para e-mails/WhatsApps configurados. `onlyEmail` = teste manual. */
export async function sendDailyReport(opts: { date?: string; toEmail?: string } = {}) {
  const s = await reportStats(opts.date);
  const out = { emails: 0, whatsapps: 0, errors: [] as string[] };
  const emails = opts.toEmail ? [opts.toEmail] : list(await getConfig("REPORT_EMAILS"));
  if (emails.length && (await smtpConfigured())) {
    const html = await reportEmail(s);
    for (const to of emails) {
      try { await sendMail(to, `Resumo do dia · ${dm(s.date)} · ${PARK.name}`, html); out.emails++; } catch (e) { out.errors.push(`e-mail ${to}: ${(e as Error).message}`); }
    }
  } else if (emails.length) out.errors.push("SMTP não configurado");
  if (!opts.toEmail && (await conextbotConfigured())) {
    for (const raw of list(await getConfig("REPORT_WHATSAPP"))) {
      const to = normalizePhone(raw);
      if (!to) continue;
      try { await sendText(to, reportText(s)); out.whatsapps++; } catch (e) { out.errors.push(`whatsapp ${to}: ${(e as Error).message}`); }
    }
  }
  return out;
}


/** Resumo de um período (de/ate = AAAA-MM-DD, inclusive), para "como foi a semana". */
export async function periodText(from: string, to: string) {
  if (from > to) [from, to] = [to, from];
  const start = dayRange(from).start, end = dayRange(to).end, range = { gte: start, lt: end };
  const [sessions, newSess, leads, titlesNew, titlesAct, pays, passes, rolhas] = await Promise.all([
    db.chatSession.count({ where: { messages: { some: { role: "user", createdAt: range } } } }),
    db.chatSession.count({ where: { createdAt: range } }),
    db.lead.count({ where: { createdAt: range } }),
    db.title.findMany({ where: { createdAt: range, status: { not: "CANCELLED" } }, orderBy: { number: "asc" }, include: { holder: { select: { name: true } } } }),
    db.title.findMany({ where: { activatedAt: range }, orderBy: { number: "asc" }, include: { holder: { select: { name: true } } } }),
    db.payment.groupBy({ by: ["kind"], where: { status: "RECEIVED", paidAt: range }, _count: true, _sum: { valueCents: true } }),
    db.dayPass.aggregate({ where: { date: { gte: from, lte: to } }, _count: true, _sum: { totalCents: true } }),
    db.corkageFee.aggregate({ where: { date: { gte: from, lte: to } }, _count: true, _sum: { cents: true } }),
  ]);
  const names = (rows: { number: number; holder: { name: string | null } }[]) => rows.map((t) => `#${t.number} ${t.holder.name ?? "sem nome"}`).join(", ") || "nenhum";
  const rec = pays.reduce((a, g) => a + (g._sum.valueCents ?? 0), 0), recN = pays.reduce((a, g) => a + g._count, 0);
  return [
    `📊 *Resumo de ${dm(from)} a ${dm(to)}*`,
    `💬 Conversas: ${sessions} (${newSess} nova(s)) · Leads novos: ${leads}`,
    `🎫 Títulos criados: ${titlesNew.length} (${names(titlesNew)})`,
    `✅ Títulos ativados (entrada paga): ${titlesAct.length} (${names(titlesAct)})`,
    `💰 Recebido: ${brl(rec)} em ${recN} pagamento(s)` + (pays.length ? ` — ${pays.map((g) => `${g.kind}: ${brl(g._sum.valueCents ?? 0)}`).join(" · ")}` : ""),
    `🎟️ Diárias vendidas: ${passes._count} (${brl(passes._sum.totalCents ?? 0)}) · 🍾 Taxas de rolha: ${rolhas._count} (${brl(rolhas._sum.cents ?? 0)})`,
  ].join("\n");
}

/** Lista de títulos com nome do titular (sem CPF/telefone), para o administrador. */
export async function titlesList(opts: { status?: string; busca?: string; limit?: number }) {
  const map: Record<string, string> = { ATIVO: "ACTIVE", PENDENTE: "PENDING", ATRASO: "OVERDUE" };
  const where: Record<string, unknown> = { status: map[String(opts.status || "").toUpperCase()] ?? { not: "CANCELLED" } };
  if (opts.busca?.trim()) where.holder = { name: { contains: opts.busca.trim(), mode: "insensitive" } };
  const rows = await db.title.findMany({ where, orderBy: { number: "desc" }, take: Math.min(opts.limit ?? 40, 60), include: { holder: { select: { id: true, name: true } }, payments: { where: { kind: "ENTRY" }, select: { status: true } } } });
  const sellers = new Map((await db.seller.findMany({ select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  const res = [];
  for (const t of rows) {
    const sid = await sellerOfUser(t.holder.id);
    res.push({ numero: t.number, titular: t.holder.name ?? "sem nome", status: t.status, criadoEm: fmtBrt(t.createdAt), ativadoEm: t.activatedAt ? fmtBrt(t.activatedAt) : null, entrada: t.payments[0]?.status ?? "—", vendedor: sid ? sellers.get(sid) ?? null : null });
  }
  return res;
}
