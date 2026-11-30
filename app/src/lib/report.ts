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
