// Portaria: credencial (QR) de cada pessoa, regras de acesso e registro de entradas.
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "./db";
import { getConfig } from "./config";
import { depState, CHILD_MAX_AGE } from "./rules";
import { phoneVariants } from "./phone";
import { relation as relL } from "./labels";
import { fmtBrt } from "./time";
import { photoSet } from "./photo";

const secret = () => process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me";
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (s: string) => createHmac("sha256", secret()).update("portaria:" + s).digest("base64url").slice(0, 22);

/** Credencial estável da pessoa: "T:<titleId>" (titular), "D:<dependentId>" (dependente), "G:<integrante de grupo>" ou "P:<ingresso do dia>", assinada. */
export function makeToken(kind: "T" | "D" | "G" | "P", id: string) { const p = `${kind}:${id}`; return `${b64(p)}.${sign(p)}`; }
export function parseToken(token: string): { kind: "T" | "D" | "G" | "P"; id: string } | null {
  const [a, sig] = (token || "").trim().split(".");
  if (!a || !sig) return null;
  let p = ""; try { p = Buffer.from(a, "base64url").toString("utf8"); } catch { return null; }
  const want = sign(p);
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  const m = /^([TDGP]):([\w-]+)$/.exec(p);
  return m ? { kind: m[1] as "T" | "D" | "G" | "P", id: m[2] } : null;
}
export async function credentialUrl(token: string) {
  return `${((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "")}/portaria?c=${token}`;
}

export type Level = "ok" | "warn" | "denied";
export type Person = {
  token: string; kind: "MEMBER" | "DEPENDENT"; titleId: string; dependentId: string | null; name: string; relation: string; age: number | null;
  titleCode: string; titleStatus: string; validUntil: string | null; level: Level; reasons: string[]; lastToday: string | null;
  photoKind: "USER" | "DEPENDENT"; photoId: string; photoV: number | null; birth: string | null; cpfMasked: string | null;
  holderName: string; holderPhone: string | null;
};
const maskCpf = (c?: string | null) => { const d = (c ?? "").replace(/\D/g, ""); return d.length === 11 ? `•••.•••.•••-${d.slice(-2)}` : null; };
const bday = (d?: Date | null) => (d ? new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(d) : null);

const startOfDayBrt = () => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}T00:00:00-03:00`);

type TitleFull = NonNullable<Awaited<ReturnType<typeof loadTitle>>>;
const loadTitle = (id: string) => db.title.findUnique({ where: { id }, include: { holder: true, dependents: { orderBy: { name: "asc" } }, payments: true, acceptances: { select: { version: true } } } });

/** Regras de entrada. "denied" bloqueia (só passa com liberação registrada); "warn" avisa mas deixa entrar. */
function evaluate(t: TitleFull, who: { kind: "T" } | { kind: "D"; dep: TitleFull["dependents"][number] }, todayLast: Date | null): { level: Level; reasons: string[] } {
  const denied: string[] = [], warn: string[] = [];
  const now = new Date();
  if (t.status === "CANCELLED") denied.push("Título cancelado");
  else if (t.status === "PENDING") denied.push("A entrada do título ainda não foi paga");
  else if (t.status === "EXPIRED" || (t.validUntil && t.validUntil < now)) denied.push(`Título vencido em ${t.validUntil ? fmtBrt(t.validUntil) : "-"}. Precisa renovar`);
  else if (t.status === "OVERDUE") denied.push("Parcela em atraso");
  if (who.kind === "D") {
    const st = depState(who.dep);
    if (st.blocked) denied.push(`Filho(a) com mais de ${CHILD_MAX_AGE} anos: sem acesso pelo título`);
    else if (st.missing) warn.push("Filho(a) sem data de nascimento cadastrada: confira a idade");
    else if (st.soon && st.turnsBlockedOn) warn.push(`Perde o acesso em ${fmtBrt(st.turnsBlockedOn)} (completa ${CHILD_MAX_AGE + 1} anos)`);
  }
  if (t.validUntil && !denied.length) { const d = Math.ceil((t.validUntil.getTime() - now.getTime()) / 864e5); if (d <= 7) warn.push(`Título vence em ${d <= 0 ? "poucas horas" : d + " dia" + (d === 1 ? "" : "s")}`); }
  if (todayLast) warn.push(`Já entrou hoje às ${todayLast.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`);
  return { level: denied.length ? "denied" : warn.length ? "warn" : "ok", reasons: [...denied, ...warn] };
}

/** Pessoas do título (titular + dependentes) já avaliadas. */
export async function familyOf(titleId: string): Promise<Person[]> {
  const t = await loadTitle(titleId);
  if (!t) return [];
  const since = startOfDayBrt();
  const today = await db.entry.findMany({ where: { titleId, at: { gte: since }, result: { in: ["OK", "OVERRIDE"] } }, orderBy: { at: "desc" } });
  const last = (dep: string | null) => today.find((e) => (dep ? e.dependentId === dep : e.kind === "MEMBER"))?.at ?? null;
  const uph = await photoSet("USER", [t.holderId]), dph = await photoSet("DEPENDENT", t.dependents.map((d) => d.id));
  const base = { titleId, titleCode: t.code ?? String(t.number).padStart(3, "0"), titleStatus: t.status, validUntil: t.validUntil ? t.validUntil.toISOString() : null, holderName: t.holder.name || "Titular", holderPhone: t.holder.phone };
  const out: Person[] = [];
  const h = evaluate(t, { kind: "T" }, last(null));
  out.push({ ...base, token: makeToken("T", t.id), kind: "MEMBER", dependentId: null, name: t.holder.name || "Titular", relation: "Titular", age: t.holder.birthDate ? Math.floor((Date.now() - t.holder.birthDate.getTime()) / 31557600000) : null, level: h.level, reasons: h.reasons, lastToday: last(null)?.toISOString() ?? null, photoKind: "USER", photoId: t.holderId, photoV: uph.get(t.holderId) ?? null, birth: bday(t.holder.birthDate), cpfMasked: maskCpf(t.holder.cpf) });
  for (const d of t.dependents) {
    const ev = evaluate(t, { kind: "D", dep: d }, last(d.id));
    out.push({ ...base, token: makeToken("D", d.id), kind: "DEPENDENT", dependentId: d.id, name: d.name, relation: relL[d.relation] ?? d.relation, age: depState(d).age, level: ev.level, reasons: ev.reasons, lastToday: last(d.id)?.toISOString() ?? null, photoKind: "DEPENDENT", photoId: d.id, photoV: dph.get(d.id) ?? null, birth: bday(d.birthDate), cpfMasked: maskCpf(d.cpf) });
  }
  return out;
}

/** Integrante de grupo de visitação ("G:<memberId>"): vale a conferência do nome na lista; fatura em aberto e data diferente só avisam. */
async function groupPerson(memberId: string): Promise<(Person & { _group: { id: string; cancelled: boolean } }) | null> {
  const m = await db.groupMember.findUnique({ where: { id: memberId }, include: { group: { include: { members: { select: { enteredAt: true } } } } } });
  if (!m) return null;
  const g = m.group, now = new Date(), since = startOfDayBrt();
  const denied: string[] = [], warn: string[] = [];
  if (g.status === "CANCELLED") denied.push("Grupo cancelado");
  const { memberNote } = await import("./group-pay");
  const pay = await memberNote(g.id, m.id);
  if (pay) warn.push(pay);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
  if (g.visitDate && g.visitDate !== today) warn.push(`Visita do grupo marcada para ${g.visitDate.split("-").reverse().join("/")}`);
  const todayIn = m.enteredAt && m.enteredAt >= since ? m.enteredAt : null;
  if (todayIn) warn.push(`Já entrou hoje às ${todayIn.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`);
  const inside = g.members.filter((x) => x.enteredAt && x.enteredAt >= since).length;
  return {
    token: makeToken("G", m.id), kind: "MEMBER", titleId: g.id, dependentId: m.id, name: m.name, relation: `${m.kind === "CHILD" ? "Criança" : "Adulto"} · grupo (${inside}/${g.members.length} entraram)${g.corkageCents ? " · rolha na fatura do grupo" : ""}`, age: null,
    titleCode: "GRUPO", titleStatus: "ACTIVE", validUntil: null, level: denied.length ? "denied" : warn.length ? "warn" : "ok", reasons: [...denied, ...warn], lastToday: todayIn?.toISOString() ?? null,
    photoKind: "USER", photoId: m.id, photoV: null, birth: null, cpfMasked: null, holderName: g.name, holderPhone: m.phone, _group: { id: g.id, cancelled: g.status === "CANCELLED" },
  };
}

/** Credencial lida (QR) → família inteira do título, com a pessoa lida em destaque. */
export async function lookupToken(token: string) {
  const p = parseToken(token);
  if (!p || p.kind === "P") return null; // ingresso de visitante é conferido na tela da piscina
  if (p.kind === "G") { const gp = await groupPerson(p.id); if (!gp) return null; const { _group, ...person } = gp; void _group; return { scannedId: gp.dependentId, family: [person] }; }
  let titleId: string | null = null, dependentId: string | null = null;
  if (p.kind === "T") titleId = p.id;
  else { const d = await db.dependent.findUnique({ where: { id: p.id }, select: { titleId: true } }); titleId = d?.titleId ?? null; dependentId = p.id; }
  if (!titleId) return null;
  const family = await familyOf(titleId);
  return family.length ? { scannedId: dependentId, family } : null;
}

/** Busca manual por nome, CPF ou telefone (titulares e dependentes). Devolve os títulos encontrados. */
export async function searchTitles(q: string) {
  const text = q.trim(), digits = text.replace(/\D/g, "");
  if (text.length < 2) return [];
  const like = { contains: text, mode: "insensitive" as const };
  const phone = digits.length >= 4 ? { in: phoneVariants(digits) } : undefined;
  const titles = await db.title.findMany({
    where: { status: { not: "CANCELLED" }, OR: [{ holder: { is: { OR: [{ name: like }, ...(digits.length >= 3 ? [{ cpf: { contains: digits } }] : []), ...(phone ? [{ phone }] : []), ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] } } }, { dependents: { some: { OR: [{ name: like }, ...(digits.length >= 3 ? [{ cpf: { contains: digits } }] : [])] } } }, ...(text.length >= 3 ? [{ code: { equals: text.toUpperCase().replace(/[^A-Z0-9]/g, ""), mode: "insensitive" as const } }] : []), ...(digits && digits.length <= 4 ? [{ number: Number(digits) }] : [])] },
    include: { holder: { select: { name: true, phone: true } }, dependents: { select: { name: true } } }, take: 8, orderBy: { number: "asc" },
  });
  return titles.map((t) => ({ titleId: t.id, code: t.code ?? String(t.number).padStart(3, "0"), holder: t.holder.name || t.holder.phone || "Sem nome", status: t.status, deps: t.dependents.length, match: t.dependents.find((d) => d.name.toLowerCase().includes(text.toLowerCase()))?.name ?? null }));
}

export type EntryInput = { token: string; override?: boolean; reason?: string; method: "QR" | "MANUAL" };

/** Registra a entrada de uma pessoa, reavaliando as regras no servidor. */
export async function registerEntry(inp: EntryInput, staffId: string) {
  const p = parseToken(inp.token);
  if (!p) return { ok: false as const, error: "Credencial inválida" };
  if (p.kind === "P") return { ok: false as const, error: "Ingresso de visitante: a entrada já foi registrada na venda" };
  if (p.kind === "G") {
    const gp = await groupPerson(p.id);
    if (!gp) return { ok: false as const, error: "Pessoa não encontrada no grupo (talvez tenha sido removida da lista)" };
    const { _group, ...person } = gp;
    if (person.level === "denied" && !inp.override) return { ok: false as const, denied: true as const, reasons: person.reasons, error: person.reasons[0] ?? "Entrada negada" };
    if (person.level === "denied" && (inp.reason ?? "").trim().length < 4) return { ok: false as const, error: "Informe o motivo da liberação" };
    const e = await db.entry.create({ data: { kind: "GROUP", personName: person.name, relation: `Grupo ${person.holderName}`, result: person.level === "denied" ? "OVERRIDE" : "OK", reason: person.reasons.join(" · ").slice(0, 300) || null, method: inp.method, staffId } });
    await db.groupMember.update({ where: { id: p.id }, data: { enteredAt: new Date(), enteredById: staffId } });
    void _group;
    return { ok: true as const, id: e.id, person };
  }
  let titleId: string, dependentId: string | null = null;
  if (p.kind === "T") titleId = p.id;
  else { const d = await db.dependent.findUnique({ where: { id: p.id }, select: { titleId: true } }); if (!d) return { ok: false as const, error: "Dependente não encontrado (talvez tenha sido removido)" }; titleId = d.titleId; dependentId = p.id; }
  const person = (await familyOf(titleId)).find((x) => (dependentId ? x.dependentId === dependentId : x.kind === "MEMBER"));
  if (!person) return { ok: false as const, error: "Pessoa não encontrada" };
  if (person.level === "denied" && !inp.override) return { ok: false as const, denied: true as const, reasons: person.reasons, error: person.reasons[0] ?? "Entrada negada" };
  if (person.level === "denied" && (inp.reason ?? "").trim().length < 4) return { ok: false as const, error: "Informe o motivo da liberação" };
  const e = await db.entry.create({
    data: { kind: person.kind, titleId, dependentId, personName: person.name, relation: person.relation, result: person.level === "denied" ? "OVERRIDE" : "OK", reason: person.level === "denied" ? `${inp.reason!.trim()} (negado por: ${person.reasons.join("; ")})`.slice(0, 500) : person.reasons.join("; ") || null, method: inp.method, staffId },
  });
  return { ok: true as const, id: e.id, person };
}
