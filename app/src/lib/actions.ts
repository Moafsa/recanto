// Ações de sócio usadas pela Pérola. REGRA DE OURO: todas recebem o userId da pessoa que está
// conversando (definido pelo servidor a partir do login/telefone verificado, nunca pelo modelo)
// e só enxergam/alteram registros desse usuário.
import { db } from "./db";
import { brl } from "./park";
import { chargeTitle, chargeRenewal, chargeExisting, renewalPriceCents, type BillingType, type TitleBilling } from "./asaas";
import { personalLink, photoRule, LOCK_MSG, savePhoto, sniffImage } from "./photo";
import { familyOf } from "./portaria";
import { fetchMedia, sendImage } from "./conextbot";
import { normalizePhone, phoneVariants } from "./phone";
import { getConfig } from "./config";
import { validity } from "./renewal";
import { missingForContract, activeTemplate } from "./contract";
import { createTitle } from "./titles";
import { audit } from "./notices";
import { fmtBrt } from "./time";
import { logActivity } from "./crm";
import { cpfValid, depInputError, depState, onlyDigits, CHILD_MAX_AGE, birthValid } from "./rules";
import { relation, payStatus, titleStatus } from "./labels";

export type R = { ok: boolean; message: string; data?: unknown };
export type Who = { userId: string; channel: string };

const fail = (message: string): R => ({ ok: false, message });
const maskCpf = (c?: string | null) => (c && onlyDigits(c).length === 11 ? `•••.•••.•••-${onlyDigits(c).slice(-2)}` : null);
const RELATIONS = ["SPOUSE", "CHILD", "FATHER", "MOTHER", "IN_LAW"] as const;
const MAX_BY_RELATION: Record<string, number> = { SPOUSE: 1, FATHER: 1, MOTHER: 1, IN_LAW: 2 };
const MAX_DEPS = 12;

async function myTitles(userId: string) {
  return db.title.findMany({
    where: { holderId: userId, status: { not: "CANCELLED" } },
    include: { dependents: { orderBy: { name: "asc" } }, payments: { orderBy: [{ kind: "asc" }, { number: "asc" }] }, acceptances: { select: { version: true } } },
    orderBy: { number: "asc" },
  });
}

/** Título alvo: o informado (se for do usuário) ou o único título ativo/pendente dele. */
async function targetTitle(userId: string, titleId?: string | null) {
  const titles = await myTitles(userId);
  if (!titles.length) return { error: "Você ainda não tem título de sócio. Posso te ajudar a contratar." as const };
  if (titleId) {
    const t = titles.find((x) => x.id === titleId);
    return t ? { title: t } : { error: "Título não encontrado no seu cadastro." as const };
  }
  if (titles.length > 1) return { error: "Há mais de um título no cadastro; informe qual (número)." as const };
  return { title: titles[0] };
}

export async function myOverview(userId: string): Promise<R> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return fail("Cadastro não encontrado.");
  const titles = await myTitles(userId);
  const contractVersion = (await activeTemplate()).version;
  return {
    ok: true,
    message: "ok",
    data: {
      cadastro: { nome: user.name, email: user.email, telefone: user.phone, cpf: maskCpf(user.cpf), cpfCadastrado: !!user.cpf, nascimento: user.birthDate ? fmtBrt(user.birthDate) : null, endereco: user.street ? `${user.street}, ${user.streetNumber ?? "s/n"}, ${user.district ?? ""} ${user.city ?? ""}/${user.state ?? ""}` : null, faltaParaContrato: missingForContract(user) },
      titulos: titles.map((t) => ({
        id: t.id, codigo: t.code ?? String(t.number).padStart(3, "0"), situacao: titleStatus[t.status] ?? t.status, lote: t.lot === "PROMO" ? "promocional" : "normal",
        plano: `Entrada ${brl(t.entryCents)} + ${t.installments}x de ${brl(t.installmentCents)} (total ${brl(t.totalCents)})`,
        vigencia: (() => { const v = validity(t); return v.until ? `${v.state === "expired" ? "VENCIDO em" : "válido até"} ${fmtBrt(v.until)}${v.state === "soon" ? ` (faltam ${v.daysLeft} dias, já pode renovar)` : ""}` : "ainda não iniciada (começa quando a entrada é paga)"; })(),
        contratoAceito: t.acceptances.some((a) => a.version === contractVersion),
        dependentes: t.dependents.map((d) => {
          const st = depState(d);
          return { id: d.id, nome: d.name, parentesco: relation[d.relation] ?? d.relation, idade: st.age, cpf: maskCpf(d.cpf),
            situacao: st.blocked ? `BLOQUEADO(A): filho(a) com mais de ${CHILD_MAX_AGE} anos` : st.soon && st.turnsBlockedOn ? `completa ${CHILD_MAX_AGE + 1} anos em ${fmtBrt(st.turnsBlockedOn)} e perde o acesso` : st.missing ? "falta data de nascimento" : "com acesso" };
        }),
        cobrancas: t.payments.map((p) => ({ id: p.id, descricao: p.kind === "ENTRY" ? "Entrada" : p.kind === "RENEWAL" ? `Renovação ${p.number}` : `Parcela ${p.number} de ${t.installments}`, valor: brl(p.valueCents + p.feeCents), vencimento: fmtBrt(p.dueDate), situacao: payStatus[p.status] ?? p.status, link: p.status === "PENDING" || p.status === "OVERDUE" ? p.invoiceUrl : null, ...(p.billingType === "PIX_AUTOMATICO" && p.kind === "INSTALLMENT" && p.status === "PENDING" ? { observacao: "PIX Automático: o banco debita na data (se a autorização estiver ativa); não precisa gerar fatura" } : {}) })),
      })),
    },
  };
}

export async function updateProfile(who: Who, input: { name?: string; email?: string; cpf?: string; nascimento?: string; cep?: string; rua?: string; numero?: string; complemento?: string; bairro?: string; cidade?: string; uf?: string }): Promise<R> {
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    if (input.name.trim().length < 3) return fail("Informe o nome completo.");
    data.name = input.name.trim();
  }
  if (input.email !== undefined) {
    const e = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return fail("E-mail inválido.");
    const other = await db.user.findUnique({ where: { email: e } });
    if (other && other.id !== who.userId) return fail("Este e-mail já está em outro cadastro. Fale com o Leo se precisar unificar.");
    data.email = e;
  }
  if (input.cpf !== undefined) {
    if (!cpfValid(input.cpf)) return fail("CPF inválido.");
    data.cpf = onlyDigits(input.cpf);
  }
  if (input.nascimento !== undefined) { if (!birthValid(input.nascimento)) return fail("Data de nascimento inválida (use dia/mês/ano)."); data.birthDate = new Date(input.nascimento); }
  if (input.cep !== undefined) { const c = onlyDigits(input.cep); if (c.length !== 8) return fail("CEP inválido."); data.cep = `${c.slice(0, 5)}-${c.slice(5)}`; }
  const addr: [string, string | undefined][] = [["street", input.rua], ["streetNumber", input.numero], ["complement", input.complemento], ["district", input.bairro], ["city", input.cidade]];
  for (const [k, v] of addr) if (v !== undefined) data[k] = v.trim().slice(0, 120) || null;
  if (input.uf !== undefined) { if (!/^[A-Za-z]{2}$/.test(input.uf.trim())) return fail("UF inválida (2 letras)."); data.state = input.uf.trim().toUpperCase(); }
  if (!Object.keys(data).length) return fail("Nada para atualizar.");
  await db.user.update({ where: { id: who.userId }, data });
  await audit({ actorId: who.userId, channel: who.channel, action: "PERFIL_ATUALIZADO", detail: Object.keys(data).join(", ") });
  return { ok: true, message: "Cadastro atualizado." };
}

type DepIn = { name: string; relation: string; birthDate: string; cpf: string; phone?: string };

/** WhatsApp do dependente (opcional): normaliza e garante que não pertence a outra pessoa. */
export async function depPhone(input: string | undefined, ignoreDepId?: string): Promise<{ ok: true; phone: string | null } | { ok: false; msg: string }> {
  if (input === undefined || input.trim() === "") return { ok: true, phone: null };
  const p = normalizePhone(input);
  if (!p) return { ok: false, msg: "Telefone inválido. Use DDD + número, por exemplo (54) 99999-9999." };
  const v = phoneVariants(p);
  if (await db.user.findFirst({ where: { phone: { in: v } }, select: { id: true } })) return { ok: false, msg: "Este número já está cadastrado como titular de outro cadastro (ou é o seu). Use o WhatsApp próprio do dependente." };
  if (await db.dependent.findFirst({ where: { phone: { in: v }, ...(ignoreDepId ? { id: { not: ignoreDepId } } : {}) }, select: { id: true } })) return { ok: false, msg: "Este número já está vinculado a outro dependente." };
  return { ok: true, phone: p };
}

async function validateNewDep(title: NonNullable<Awaited<ReturnType<typeof targetTitle>>["title"]>, holderCpf: string | null | undefined, d: DepIn, ignoreId?: string): Promise<string | null> {
  if (!(RELATIONS as readonly string[]).includes(d.relation)) return "Parentesco inválido (use cônjuge, filho(a), pai, mãe ou sogro(a)).";
  const bad = depInputError(d);
  if (bad) return bad;
  const cpf = onlyDigits(d.cpf);
  if (holderCpf === cpf || title.dependents.some((x) => x.id !== ignoreId && x.cpf === cpf)) return "Este CPF já está neste título.";
  if (d.relation === "CHILD" && depState({ relation: "CHILD", birthDate: d.birthDate }).blocked) return `Filho(a) com mais de ${CHILD_MAX_AGE} anos não pode ser incluído(a) no título.`;
  const others = title.dependents.filter((x) => x.id !== ignoreId);
  const cap = MAX_BY_RELATION[d.relation];
  if (cap && others.filter((x) => x.relation === d.relation).length >= cap) return `O título já tem ${cap} ${relation[d.relation]?.toLowerCase()} cadastrado(a) (limite do plano).`;
  if (others.length >= MAX_DEPS) return `Limite de ${MAX_DEPS} dependentes por título.`;
  return null;
}

export async function addDependent(who: Who, input: DepIn & { titleId?: string }): Promise<R> {
  const t = await targetTitle(who.userId, input.titleId);
  if ("error" in t) return fail(t.error!);
  const user = await db.user.findUnique({ where: { id: who.userId } });
  const err = await validateNewDep(t.title, user?.cpf, input);
  if (err) return fail(err);
  const ph = await depPhone(input.phone);
  if (!ph.ok) return fail(ph.msg);
  const created = await db.dependent.create({
    data: { titleId: t.title.id, name: input.name.trim(), relation: input.relation, cpf: onlyDigits(input.cpf), birthDate: new Date(input.birthDate), phone: ph.phone },
  });
  await audit({ actorId: who.userId, channel: who.channel, action: "DEPENDENTE_ADICIONADO", detail: `${created.name} (${input.relation}) no título ${t.title.code ?? t.title.number}` });
  return { ok: true, message: `${created.name} cadastrado(a) como ${relation[input.relation]?.toLowerCase()} no título ${t.title.code ?? t.title.number}.`, data: { id: created.id } };
}

async function ownDependent(userId: string, depId: string) {
  const dep = await db.dependent.findUnique({ where: { id: depId }, include: { title: true } });
  if (!dep || dep.title.holderId !== userId) return null;
  return dep;
}

export async function updateDependent(who: Who, input: { id: string; name?: string; relation?: string; birthDate?: string; cpf?: string; phone?: string }): Promise<R> {
  const dep = await ownDependent(who.userId, input.id);
  if (!dep) return fail("Dependente não encontrado no seu título.");
  const t = await targetTitle(who.userId, dep.titleId);
  if ("error" in t) return fail(t.error!);
  const user = await db.user.findUnique({ where: { id: who.userId } });
  const merged: DepIn = {
    name: input.name ?? dep.name, relation: input.relation ?? dep.relation,
    birthDate: input.birthDate ?? (dep.birthDate ? dep.birthDate.toISOString().slice(0, 10) : ""), cpf: input.cpf ?? dep.cpf ?? "",
  };
  const err = await validateNewDep(t.title, user?.cpf, merged, dep.id);
  if (err) return fail(err);
  const ph = await depPhone(input.phone, dep.id);
  if (!ph.ok) return fail(ph.msg);
  await db.dependent.update({ where: { id: dep.id }, data: { name: merged.name.trim(), relation: merged.relation, cpf: onlyDigits(merged.cpf), birthDate: new Date(merged.birthDate), ...(input.phone !== undefined ? { phone: ph.phone } : {}) } });
  await audit({ actorId: who.userId, channel: who.channel, action: "DEPENDENTE_ATUALIZADO", detail: `${dep.name} → ${merged.name} (${merged.relation})` });
  return { ok: true, message: `Dados de ${merged.name} atualizados.` };
}

export async function removeDependent(who: Who, input: { id: string }): Promise<R> {
  const dep = await ownDependent(who.userId, input.id);
  if (!dep) return fail("Dependente não encontrado no seu título.");
  await db.dependent.delete({ where: { id: dep.id } });
  await audit({ actorId: who.userId, channel: who.channel, action: "DEPENDENTE_REMOVIDO", detail: `${dep.name} (${dep.relation}) do título ${dep.title.code ?? dep.title.number}` });
  return { ok: true, message: `${dep.name} foi removido(a) do título ${dep.title.code ?? dep.title.number}.` };
}

export async function myInvoices(userId: string, includePaid = false): Promise<R> {
  const titles = await myTitles(userId);
  const rows = titles.flatMap((t) => t.payments.filter((p) => includePaid || p.status === "PENDING" || p.status === "OVERDUE").map((p) => ({
    id: p.id, titulo: t.number, semFatura: !p.invoiceUrl && p.status !== "RECEIVED", descricao: p.kind === "ENTRY" ? "Entrada" : `Parcela ${p.number} de ${t.installments}`, valor: brl(p.valueCents),
    vencimento: fmtBrt(p.dueDate), situacao: payStatus[p.status] ?? p.status, link: p.invoiceUrl,
    ...(p.status === "RECEIVED" && p.paidAt ? { pagoEm: fmtBrt(p.paidAt) } : {}),
  })));
  if (!titles.length) return fail("Você ainda não tem título de sócio.");
  return { ok: true, message: rows.length ? "ok" : "Nenhuma cobrança em aberto. Tudo em dia! 🎉", data: rows };
}

export async function contractTitle(who: Who, input: { installments: number; name: string; cpf: string; dependents?: DepIn[]; billing?: TitleBilling }): Promise<R> {
  if (![3, 6, 12].includes(input.installments)) return fail("Escolha 3, 6 ou 12 parcelas.");
  if (input.name.trim().length < 3) return fail("Informe o nome completo do titular.");
  if (!cpfValid(input.cpf)) return fail("CPF do titular inválido.");
  const existing = await myTitles(who.userId);
  if (existing.length) return fail(`Você já tem o título ${existing[0].code ?? existing[0].number} (${titleStatus[existing[0].status]}). Para outro título, fale com o Leo.`);
  const cpf = onlyDigits(input.cpf);
  const cpfInUse = await db.user.findFirst({ where: { cpf, id: { not: who.userId } } });
  if (cpfInUse) return fail("Este CPF já está em outro cadastro. Fale com o Leo para regularizar.");
  const deps = input.dependents ?? [];
  const seen = new Set<string>([cpf]);
  for (const [i, d] of deps.entries()) {
    const bad = depInputError(d) || (!(RELATIONS as readonly string[]).includes(d.relation) ? "Parentesco inválido." : null)
      || (d.relation === "CHILD" && depState({ relation: "CHILD", birthDate: d.birthDate }).blocked ? `${d.name}: filho(a) acima de ${CHILD_MAX_AGE} anos não entra no título.` : null);
    if (bad) return fail(bad);
    const c = onlyDigits(d.cpf);
    if (seen.has(c)) return fail(`CPF repetido (${d.name}).`);
    seen.add(c);
    const cap = MAX_BY_RELATION[d.relation];
    if (cap && deps.filter((x) => x.relation === d.relation).length > cap) return fail(`Limite de ${cap} ${relation[d.relation]?.toLowerCase()} no plano.`);
    if (i >= MAX_DEPS) return fail(`Limite de ${MAX_DEPS} dependentes.`);
  }
  await db.user.update({ where: { id: who.userId }, data: { name: input.name.trim(), cpf } });
  const title = await createTitle({ holderId: who.userId, installments: input.installments as 3 | 6 | 12, dependents: deps });
  try {
    const asked: TitleBilling = input.billing === "BOLETO" || input.billing === "CREDIT_CARD" || input.billing === "PIX_AUTOMATICO" ? input.billing : "PIX";
    const ch = await chargeTitle(title.id, cpf, asked);
    const billing: TitleBilling = asked === "PIX_AUTOMATICO" && !ch.auto ? "PIX" : asked;
    // o lead desse telefone virou cliente: sai do funil de venda (e dos follow-ups)
    const holder = await db.user.findUnique({ where: { id: who.userId }, select: { phone: true } });
    if (holder?.phone) {
      const ls = await db.lead.findMany({ where: { phone: { in: phoneVariants(holder.phone) }, status: { in: ["NEW", "CONTACTED", "NEGOTIATING"] } }, select: { id: true } });
      for (const l of ls) { await db.lead.update({ where: { id: l.id }, data: { status: "WON" } }); await logActivity(l.id, "STATUS", `Pérola: título ${title.code ?? title.number} contratado; lead marcado como Fechado.`); }
    }
    const entryUrl = ch.entryUrl;
    await audit({ actorId: who.userId, channel: who.channel, action: "TITULO_CONTRATADO", detail: `Título ${title.code ?? title.number} (${title.lot}), ${input.installments}x, ${deps.length} dependente(s), pagamento ${billing}` });
    return { ok: true, message: "Título reservado! Falta pagar a entrada para ativar.", data: {
      codigo: title.code ?? title.number, lote: title.lot === "PROMO" ? "promocional" : "normal",
      formaDePagamento: billing === "PIX_AUTOMATICO" ? "PIX Automático: no link, o cliente paga a entrada pelo QR (vale 24 h) e autoriza no banco o débito das parcelas. O automático só vale depois que o banco confirmar" : asked === "PIX_AUTOMATICO" ? "PIX comum (o PIX Automático não ficou disponível: avise o cliente)" : billing === "CREDIT_CARD" ? "cartão de crédito (o cliente digita o cartão no link seguro)" : billing === "BOLETO" ? "boleto" : "PIX",
      entrada: brl(ch.entryGrossCents), vencimentoEntrada: "2 dias", linkPagamentoEntrada: entryUrl,
      parcelas: `${title.installments}x de ${brl(ch.installmentGrossCents)}, 1ª em 30 dias${billing === "CREDIT_CARD" ? "; cada parcela tem o seu próprio link de cartão" : ""}`,
      ...(billing === "CREDIT_CARD" ? { taxaDoCartaoSomadaPorCobranca: `${brl(ch.entryFeeCents)} na entrada e ${brl(ch.installmentFeeCents)} em cada parcela` } : {}),
    } };
  } catch (e) {
    await db.title.update({ where: { id: title.id }, data: { status: "CANCELLED" } });
    await audit({ actorId: who.userId, channel: who.channel, action: "TITULO_FALHA_COBRANCA", detail: (e as Error).message });
    return fail("Não consegui gerar a cobrança agora. Nada foi cobrado; tente novamente em instantes ou fale com o Leo.");
  }
}


/** Renovação anual do título (gera a cobrança com a forma escolhida). */
export async function renewTitleAction(who: Who, input: { billing: BillingType; titleId?: string }): Promise<R> {
  const t = await targetTitle(who.userId, input.titleId);
  if ("error" in t) return fail(t.error!);
  if (t.title.status === "PENDING") return fail("O título ainda aguarda o pagamento da entrada; a renovação vale depois que ele estiver ativo.");
  const v = validity(t.title);
  if (v.state === "ok") return fail(`O título está válido até ${fmtBrt(v.until!)}. A renovação abre 30 dias antes do vencimento.`);
  if (!(await renewalPriceCents())) return fail("O valor da renovação ainda não foi definido pelo parque. Oriente o cliente a falar com a gente pelo WhatsApp do parque.");
  const user = await db.user.findUnique({ where: { id: who.userId } });
  if (!user?.cpf) return fail("Falta o CPF do titular no cadastro. Peça o CPF e use atualizar_meus_dados antes.");
  const billing: BillingType = input.billing === "BOLETO" || input.billing === "CREDIT_CARD" ? input.billing : "PIX";
  try {
    const r = await chargeRenewal(t.title.id, user.cpf, billing);
    await audit({ actorId: who.userId, channel: who.channel, action: "RENOVACAO_GERADA", detail: `Título ${t.title.code ?? t.title.number}, ${billing}` });
    return { ok: true, message: "Cobrança de renovação gerada.", data: { valor: brl(r.grossCents), taxaDoCartaoIncluida: r.feeCents ? brl(r.feeCents) : null, link: r.url, aoPagar: "a vigência é estendida por mais 12 meses automaticamente" } };
  } catch { return fail("Não consegui gerar a cobrança agora. Tente de novo em instantes ou fale com o parque."); }
}

/** Histórico de entradas no parque do título do cliente (titular e dependentes). */
export async function myEntries(userId: string): Promise<R> {
  const titles = await myTitles(userId);
  if (!titles.length) return fail("Você ainda não tem título de sócio.");
  const rows = await db.entry.findMany({ where: { titleId: { in: titles.map((t) => t.id) } }, orderBy: { at: "desc" }, take: 30 });
  return { ok: true, message: rows.length ? "ok" : "Nenhuma entrada registrada ainda.", data: rows.map((e) => ({ quando: fmtBrt(e.at, true), pessoa: e.personName, parentesco: e.relation, resultado: e.result === "DENIED" ? "negada" : "entrou" })) };
}

// ───────── carteirinha (QR), foto e fatura pelo chat ─────────
export type Subject = { userId?: string | null; depId?: string | null };

/** Quem é a pessoa-alvo: o titular ("eu"), um dependente dele, ou (se quem fala é dependente) ele mesmo. */
async function resolveSubject(actor: Subject, pessoa?: string) {
  if (actor.depId) {
    const d = await db.dependent.findUnique({ where: { id: actor.depId }, select: { id: true, name: true, titleId: true } });
    return d ? { kind: "DEPENDENT" as const, id: d.id, name: d.name, titleId: d.titleId } : null;
  }
  if (!actor.userId) return null;
  const titles = await myTitles(actor.userId);
  if (!titles.length) return null;
  const t = titles[0];
  const wantsSelf = !pessoa || /^(eu|titular|me)$/i.test(pessoa.trim());
  if (wantsSelf) return { kind: "USER" as const, id: actor.userId, name: (await db.user.findUnique({ where: { id: actor.userId }, select: { name: true } }))?.name || "Titular", titleId: t.id };
  const dep = titles.flatMap((x) => x.dependents).find((d) => d.id === pessoa) ?? titles.flatMap((x) => x.dependents).find((d) => d.name.toLowerCase() === pessoa.trim().toLowerCase());
  return dep ? { kind: "DEPENDENT" as const, id: dep.id, name: dep.name, titleId: dep.titleId } : null;
}

/** Link da carteirinha (QR + foto) da pessoa; no WhatsApp também manda o QR como imagem. */
export async function cardLink(who: Subject & { channel: string; phone?: string | null }, pessoa?: string): Promise<R> {
  const sub = await resolveSubject(who, pessoa);
  if (!sub) return fail("Não encontrei essa pessoa no título. Diga o nome do dependente ou \"eu\".");
  const p = (await familyOf(sub.titleId)).find((x) => (sub.kind === "DEPENDENT" ? x.dependentId === sub.id : x.kind === "MEMBER"));
  if (!p) return fail("Não foi possível montar a carteirinha agora.");
  const url = await personalLink(sub.kind === "DEPENDENT" ? "D" : "U", sub.id);
  const base = ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
  let sent = false;
  if (who.channel === "WHATSAPP" && who.phone) {
    try { await sendImage(who.phone, `${base}/api/qr/${p.token}`, `QR de entrada de ${sub.name}`); sent = true; } catch (e) { console.warn("[qr imagem]", (e as Error).message); }
  }
  return { ok: true, message: "ok", data: {
    pessoa: sub.name, parentesco: p.relation, acesso: p.level === "denied" ? "SEM ACESSO" : p.level === "warn" ? "liberado com aviso" : "liberado", motivos: p.reasons,
    linkDaCarteirinha: url, qrEnviadoComoImagem: sent,
    observacao: "SEMPRE escreva o linkDaCarteirinha por extenso na resposta (a imagem pode não chegar fora da janela de 24 h do WhatsApp). Na página do link a pessoa vê o QR e pode enviar/trocar a foto (uma troca por temporada). Se qrEnviadoComoImagem for true, diga também que o QR foi enviado como imagem; se for false, diga que o QR está na página do link.",
  } };
}

/** Usa a última foto enviada no WhatsApp como foto da pessoa escolhida (respeita a troca única por temporada). */
export async function photoFromChat(who: Subject & { sessionId: string }, pessoa?: string): Promise<R> {
  const s = await db.chatSession.findUnique({ where: { id: who.sessionId }, select: { lastMediaId: true, lastMediaAt: true, lastMediaData: true } });
  if (!s?.lastMediaId || !s.lastMediaAt || Date.now() - s.lastMediaAt.getTime() > 2 * 3600_000) return fail("Não há foto recente nesta conversa. Peça para a pessoa enviar a foto de novo (de frente, boa luz).");
  const sub = await resolveSubject(who, pessoa);
  if (!sub) return fail("Não encontrei essa pessoa no título. Diga o nome do dependente ou \"eu\".");
  const rule = await photoRule(sub.kind, sub.id);
  if (rule.locked) return fail(LOCK_MSG(rule.nextAt));
  try {
    const buf = s.lastMediaData ? Buffer.from(s.lastMediaData) : (await fetchMedia(s.lastMediaId)).buf;
    if (!sniffImage(buf)) return fail("O arquivo enviado não é uma foto válida (use JPG, PNG ou WebP).");
    const saved = await savePhoto(sub.kind, sub.id, "", buf, false);
    if (!saved.ok) return fail(saved.error);
  } catch (e) {
    console.error("[foto whatsapp]", e);
    return fail("Não consegui baixar a foto. Peça para enviar de novo ou use o link da carteirinha.");
  }
  await db.chatSession.update({ where: { id: who.sessionId }, data: { lastMediaId: null, lastMediaAt: null, lastMediaData: null } });
  await audit({ actorId: who.userId ?? null, channel: "WHATSAPP", action: "FOTO_ATUALIZADA", detail: `${sub.kind === "USER" ? "Titular" : "Dependente"} ${sub.name} (foto pelo WhatsApp)` });
  return { ok: true, message: `Foto de ${sub.name} salva. Já aparece na carteirinha e na portaria. A próxima troca só na próxima temporada.` };
}

/** Gera o link de pagamento de uma cobrança que ainda não tem fatura. */
export async function invoiceFor(who: Who, input: { paymentId: string; billing: BillingType }): Promise<R> {
  const p = await db.payment.findUnique({ where: { id: input.paymentId }, include: { title: { select: { holderId: true } } } });
  if (!p || p.title.holderId !== who.userId) return fail("Cobrança não encontrada no seu cadastro.");
  const billing: BillingType = input.billing === "BOLETO" || input.billing === "CREDIT_CARD" ? input.billing : "PIX";
  try {
    const r = await chargeExisting(p.id, billing);
    if (!r.reused) await audit({ actorId: who.userId, channel: who.channel, action: "FATURA_GERADA", detail: `Cobrança ${p.id}, ${billing}` });
    return { ok: true, message: r.reused ? "Esta cobrança já tinha fatura." : "Fatura gerada.", data: { valor: brl(r.grossCents), taxaDoCartaoIncluida: r.feeCents ? brl(r.feeCents) : null, link: r.url } };
  } catch (e) { const m = (e as Error).message; return fail(/CPF|em aberto/.test(m) ? m : "Não consegui gerar a fatura agora. Tente de novo em instantes."); }
}
