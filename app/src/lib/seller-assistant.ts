// Pérola como auxiliar do VENDEDOR (e do administrador): clientes, faturas e grupos de visitação.
// Autorização sempre no servidor: vendedor só mexe no que é dele (grupos com seu sellerId, clientes vinculados a ele).
import { db } from "./db";
import { brl } from "./park";
import { phoneVariants, normalizePhone } from "./phone";
import { cpfValid } from "./rules";
import { addMembers, describeGroup, groupUrl, newGroup, totals, MAX_GROUP } from "./groups";
import { chargeGroup, type BillingType } from "./asaas";
import { contractTitle, invoiceFor, myInvoices, type R } from "./actions";
import { logActivity } from "./crm";
import { audit } from "./notices";
import { upsertUser } from "./session";

export type AssistActor = { userId: string | null; isAdmin: boolean; sellerId?: string | null };
type Tool = { name: string; description: string; schema: Record<string, unknown> };
const S = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const str = (description?: string) => ({ type: "string", description });
const CONF = { type: "boolean", description: "true SOMENTE depois de o vendedor/administrador confirmar claramente" };
const GID = str("id do grupo (de grupo_ver/grupo_criar). Vazio = o último grupo aberto desta pessoa");
const PAG = { type: "string", enum: ["PIX", "BOLETO", "CARTAO"] };
const BILL = { PIX: "PIX", BOLETO: "BOLETO", CARTAO: "CREDIT_CARD" } as const;

export const groupTools: Tool[] = [
  { name: "grupo_criar", description: "Cria um grupo de visitação (excursão, empresa, igreja, escola...) com lista de pessoas vazia. Devolve o link ÚNICO da lista, que o organizador compartilha com os integrantes.", schema: S({ nome: str("nome do grupo"), data_visita: str("AAAA-MM-DD (opcional)"), observacao: str() }, ["nome"]) },
  { name: "grupo_atualizar", description: "Muda nome, data da visita ou observação de um grupo.", schema: S({ grupo_id: GID, nome: str(), data_visita: str("AAAA-MM-DD"), observacao: str() }) },
  { name: "grupo_adicionar_pessoas", description: `Cadastra pessoas na lista do grupo (até ${MAX_GROUP}). Extraia você mesma os nomes do texto, da transcrição de áudio ou da foto/PDF da lista que a pessoa enviou. Telefone é opcional. Marque criança quando a lista disser (criança, menor, filho pequeno ou idade baixa).`, schema: S({ grupo_id: GID, pessoas: { type: "array", items: S({ nome: str(), telefone: str("com DDD, se houver"), tipo: { type: "string", enum: ["ADULTO", "CRIANCA"] } }, ["nome"]) } }, ["pessoas"]) },
  { name: "grupo_remover_pessoa", description: "Remove uma pessoa da lista (pelo número da lista ou pelo nome). Peça confirmação.", schema: S({ grupo_id: GID, pessoa: str("número (n) ou nome exato"), confirmado: CONF }, ["pessoa", "confirmado"]) },
  { name: "grupo_ver", description: "Mostra um grupo (pessoas, total, situação da fatura, link da lista e quantos já entraram). Sem grupo_id e com vários grupos, lista os últimos.", schema: S({ grupo_id: GID }) },
  { name: "grupo_precos", description: "Altera o valor por adulto/criança ou o desconto do grupo (promoção, negociação). SÓ o administrador pode. Valores em reais.", schema: S({ grupo_id: GID, valor_adulto: { type: "number" }, valor_crianca: { type: "number" }, desconto_total: { type: "number", description: "abatimento em reais sobre o total" }, confirmado: CONF }, ["confirmado"]) },
  { name: "grupo_gerar_fatura", description: "Gera a fatura ÚNICA do grupo (PIX, boleto ou cartão) em nome de um responsável. Exige nome e CPF/CNPJ do responsável e confirmação do total. Se a lista mudar depois, gere de novo.", schema: S({ grupo_id: GID, responsavel_nome: str(), responsavel_cpf: str("CPF ou CNPJ"), pagamento: PAG, confirmado: CONF }, ["responsavel_nome", "responsavel_cpf", "pagamento", "confirmado"]) },
];
export const clientTools: Tool[] = [
  { name: "cliente_cadastrar", description: "Cadastra um cliente/interessado (lead) vinculado a quem pede. Se o telefone já existir, só atualiza.", schema: S({ nome: str(), telefone: str("com DDD"), interesse: { type: "string", enum: ["TITULO", "DIARIA", "FESTA", "CAMPING", "OUTRO"] }, observacao: str() }, ["nome", "telefone"]) },
  { name: "cliente_contratar_titulo", description: "Contrata o título de sócio PARA um cliente (cria cadastro, título, dependentes e gera a cobrança). Exige todos os dados e confirmação clara do plano e da forma de pagamento. O cliente fica vinculado ao vendedor.", schema: S({
    nome: str("nome completo do titular"), cpf: str(), telefone: str("WhatsApp do titular com DDD"), parcelas: { type: "integer", enum: [3, 6, 12] }, pagamento: PAG,
    dependentes: { type: "array", items: S({ nome: str(), parentesco: { type: "string", enum: ["SPOUSE", "CHILD", "FATHER", "MOTHER", "IN_LAW"] }, nascimento: str("AAAA-MM-DD"), cpf: str() }, ["nome", "parentesco", "nascimento", "cpf"]) }, confirmado: CONF }, ["nome", "cpf", "telefone", "parcelas", "pagamento", "confirmado"]) },
  { name: "cliente_faturas", description: "Lista as cobranças de um cliente (pelo telefone) com os links de pagamento.", schema: S({ telefone: str(), incluir_pagas: { type: "boolean" } }, ["telefone"]) },
  { name: "cliente_gerar_fatura", description: "Gera o link de pagamento de uma cobrança do cliente que está sem fatura (semFatura=true em cliente_faturas).", schema: S({ telefone: str(), fatura_id: str(), pagamento: PAG }, ["telefone", "fatura_id", "pagamento"]) },
];
export const assistantToolNames = [...groupTools, ...clientTools].map((t) => t.name);

const ok = (message: string, data?: unknown): R => ({ ok: true, message, data });
const fail = (message: string): R => ({ ok: false, message });

/** Grupo da pessoa: administrador acessa qualquer um; vendedor só os seus. Sem id, o último grupo aberto dela. */
async function scopedGroup(a: AssistActor, id?: string) {
  const mine = a.isAdmin ? (a.userId ? { createdById: a.userId } : {}) : { sellerId: a.sellerId ?? "§" };
  if (id) { const g = await db.group.findUnique({ where: { id } }); return g && (a.isAdmin || g.sellerId === a.sellerId) ? g : null; }
  return db.group.findFirst({ where: { ...mine, status: { in: ["OPEN", "INVOICED"] } }, orderBy: { createdAt: "desc" } });
}
const NOGROUP = "Não achei esse grupo na sua conta. Use grupo_ver para listar os seus.";

/** Cliente (usuário) pelo telefone, respeitando o vínculo: vendedor só alcança clientes dele. */
async function scopedClient(a: AssistActor, phone: string) {
  const p = normalizePhone(phone);
  if (!p) return null;
  const u = await db.user.findFirst({ where: { phone: { in: phoneVariants(p) } } });
  if (!u) return null;
  if (a.isAdmin || u.sellerId === a.sellerId) return u;
  return null;
}

export async function runAssistantTool(name: string, i: Record<string, any>, a: AssistActor, ctx: { channel: string; phone?: string | null }): Promise<R> {
  if (!a.isAdmin && !a.sellerId) return fail("Sem permissão.");
  const who = a.userId ?? null;

  if (name === "grupo_criar") {
    if (String(i.nome || "").trim().length < 2) return fail("Informe o nome do grupo.");
    const g = await newGroup({ name: String(i.nome), visitDate: i.data_visita, note: i.observacao, sellerId: a.isAdmin ? null : a.sellerId, createdById: who });
    return ok("Grupo criado. Peça a lista de pessoas (pode ser texto, áudio ou foto).", await describeGroup(g.id));
  }
  if (name === "grupo_ver") {
    if (!i.grupo_id) {
      const gs = await db.group.findMany({ where: a.isAdmin ? {} : { sellerId: a.sellerId! }, orderBy: { createdAt: "desc" }, take: 10, include: { members: { select: { kind: true, enteredAt: true } } } });
      if (!gs.length) return ok("Nenhum grupo ainda.");
      return ok("Últimos grupos", gs.map((g) => ({ id: g.id, nome: g.name, dataVisita: g.visitDate, situacao: g.status, pessoas: g.members.length, entraram: g.members.filter((m) => m.enteredAt).length, total: brl(totals(g, g.members).totalCents) })));
    }
    const g = await scopedGroup(a, String(i.grupo_id)); if (!g) return fail(NOGROUP);
    const d = await describeGroup(g.id);
    if (d && d.pessoas.length > 80) return ok(`Grupo com ${d.pessoas.length} pessoas (lista abreviada)`, { ...d, pessoas: d.pessoas.slice(0, 80), aviso: "mostrando só as 80 primeiras" });
    return ok("ok", d);
  }
  // as demais precisam de um grupo
  if (name.startsWith("grupo_")) {
    const g = await scopedGroup(a, i.grupo_id ? String(i.grupo_id) : undefined);
    if (!g) return fail(i.grupo_id ? NOGROUP : "Você não tem grupo aberto. Crie um com grupo_criar.");
    if (name === "grupo_atualizar") {
      await db.group.update({ where: { id: g.id }, data: { name: i.nome ? String(i.nome).trim().slice(0, 80) : undefined, visitDate: /^\d{4}-\d{2}-\d{2}$/.test(String(i.data_visita || "")) ? i.data_visita : undefined, note: i.observacao ? String(i.observacao).slice(0, 300) : undefined } });
      return ok("Grupo atualizado.", await describeGroup(g.id));
    }
    if (name === "grupo_adicionar_pessoas") {
      const people = Array.isArray(i.pessoas) ? i.pessoas.map((p: any) => ({ nome: String(p?.nome || ""), telefone: p?.telefone ? String(p.telefone) : undefined, tipo: p?.tipo ? String(p.tipo) : undefined })) : [];
      if (!people.length) return fail("Não recebi nenhum nome. Peça a lista de novo.");
      const r = await addMembers(g.id, people);
      if (!r.ok) return fail(r.message);
      const d = (await describeGroup(g.id))!;
      return ok(`${r.added} pessoa(s) adicionada(s)${r.skipped ? `, ${r.skipped} repetida(s)/inválida(s) ignorada(s)` : ""}.${r.invalidatedInvoice ? " ATENÇÃO: a fatura anterior não vale mais (a lista mudou): gere de novo." : ""} Confira com a pessoa antes da fatura.`, { ...d, pessoas: d.pessoas.slice(-Math.min(r.added, 60)) });
    }
    if (name === "grupo_remover_pessoa") {
      if (i.confirmado !== true) return fail("Falta a confirmação clara. Pergunte antes de remover.");
      if (g.status === "PAID") return fail("Grupo já pago: só o administrador mexe na lista.");
      const ms = await db.groupMember.findMany({ where: { groupId: g.id }, orderBy: { createdAt: "asc" } });
      const ref = String(i.pessoa || "").trim();
      const m = /^\d+$/.test(ref) ? ms[Number(ref) - 1] : ms.find((x) => x.name.toLowerCase() === ref.toLowerCase());
      if (!m) return fail("Não achei essa pessoa na lista.");
      await db.groupMember.delete({ where: { id: m.id } });
      if (g.status === "INVOICED") await db.group.update({ where: { id: g.id }, data: { status: "OPEN" } });
      return ok(`${m.name} removido(a).${g.status === "INVOICED" ? " A fatura anterior não vale mais: gere de novo." : ""}`);
    }
    if (name === "grupo_precos") {
      if (!a.isAdmin) return fail("Só o administrador altera os valores do grupo. Peça para o administrador.");
      if (i.confirmado !== true) return fail("Falta a confirmação clara do administrador.");
      const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000 ? Math.round(v * 100) : undefined);
      const data = { adultCents: cents(i.valor_adulto), childCents: cents(i.valor_crianca), discountCents: cents(i.desconto_total) };
      if (g.status === "PAID") return fail("Grupo já pago: não dá para mudar os valores.");
      await db.group.update({ where: { id: g.id }, data: { ...data, ...(g.status === "INVOICED" ? { status: "OPEN" } : {}) } });
      await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "GRUPO_PRECOS", detail: `${g.id}: ${JSON.stringify(data)}` });
      return ok(`Valores atualizados.${g.status === "INVOICED" ? " A fatura anterior não vale mais: gere de novo." : ""}`, await describeGroup(g.id));
    }
    if (name === "grupo_gerar_fatura") {
      if (i.confirmado !== true) return fail("Falta a confirmação do total. Mostre o total e peça um 'sim'.");
      const doc = String(i.responsavel_cpf || "").replace(/\D/g, "");
      if (!(doc.length === 14 || (doc.length === 11 && cpfValid(doc)))) return fail("CPF/CNPJ do responsável inválido.");
      const nm = String(i.responsavel_nome || "").trim();
      if (nm.length < 3) return fail("Informe o nome do responsável.");
      try {
        const r = await chargeGroup(g.id, { name: nm, cpfCnpj: doc, billing: BILL[String(i.pagamento) as "PIX"] as BillingType ?? "PIX" });
        await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "GRUPO_FATURA", detail: `${g.id} ${r.grossCents}` });
        return ok(r.reused ? "Este grupo já tinha fatura com o mesmo valor." : "Fatura do grupo gerada.", { link: r.url, valor: brl(r.grossCents), taxaDoCartaoIncluida: r.feeCents ? brl(r.feeCents) : null, linkDaLista: await groupUrl(g.token) });
      } catch (e) { const m = (e as Error).message; return fail(/grupo|pessoas|total/i.test(m) ? m : "Não consegui gerar a fatura agora. Tente de novo em instantes."); }
    }
  }

  /* ───── clientes ───── */
  if (name === "cliente_cadastrar") {
    const phone = normalizePhone(String(i.telefone || ""));
    if (!phone) return fail("Telefone inválido (use DDD).");
    const nm = String(i.nome || "").trim().slice(0, 80);
    if (nm.length < 2) return fail("Informe o nome do cliente.");
    const sellerId = a.isAdmin ? null : a.sellerId!;
    const found = await db.lead.findFirst({ where: { phone: { in: phoneVariants(phone) } } });
    if (found && sellerId && found.sellerId && found.sellerId !== sellerId) return fail("Este telefone já está cadastrado com outro vendedor.");
    const lead = found ?? await db.lead.create({ data: { name: nm, phone, interest: i.interesse || "TITULO", source: "VENDEDOR", notes: i.observacao ? String(i.observacao).slice(0, 300) : null, sellerId, ownerId: a.userId } });
    if (found) await db.lead.update({ where: { id: found.id }, data: { name: found.name || nm, sellerId: found.sellerId ?? sellerId } });
    await logActivity(lead.id, "SYSTEM", `${found ? "Atualizado" : "Cadastrado"} pelo ${a.isAdmin ? "administrador" : "vendedor"} via Pérola.`);
    return ok(found ? "Cliente já existia; vínculo atualizado." : "Cliente cadastrado.", { nome: lead.name ?? nm, telefone: phone });
  }
  if (name === "cliente_contratar_titulo") {
    if (i.confirmado !== true) return fail("Falta a confirmação clara. Repita plano, valor e forma de pagamento e peça um 'sim'.");
    const phone = normalizePhone(String(i.telefone || ""));
    if (!phone) return fail("Telefone do titular inválido (use DDD).");
    const existing = await db.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } });
    if (existing?.sellerId && !a.isAdmin && existing.sellerId !== a.sellerId) return fail("Este cliente já é de outro vendedor.");
    const u = existing ?? await upsertUser({ phone, name: String(i.nome || "") });
    if (!u.sellerId && !a.isAdmin) await db.user.update({ where: { id: u.id }, data: { sellerId: a.sellerId! } });
    await db.lead.updateMany({ where: { phone: { in: phoneVariants(phone) }, sellerId: null }, data: { sellerId: u.sellerId ?? (a.isAdmin ? null : a.sellerId!) } });
    const r = await contractTitle({ userId: u.id, channel: ctx.channel }, {
      installments: Number(i.parcelas), name: String(i.nome || ""), cpf: String(i.cpf || ""), billing: BILL[String(i.pagamento) as "PIX"] ?? "PIX",
      dependents: (Array.isArray(i.dependentes) ? i.dependentes : []).map((d: any) => ({ name: String(d.nome || ""), relation: d.parentesco, birthDate: String(d.nascimento || ""), cpf: String(d.cpf || "") })),
    });
    if (r.ok) await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "VENDEDOR_CONTRATOU", detail: `cliente ${u.id}` });
    return r;
  }
  if (name === "cliente_faturas" || name === "cliente_gerar_fatura") {
    const u = await scopedClient(a, String(i.telefone || ""));
    if (!u) return fail("Não achei esse cliente entre os seus (vinculados a você).");
    if (name === "cliente_faturas") return myInvoices(u.id, !!i.incluir_pagas);
    return invoiceFor({ userId: u.id, channel: ctx.channel }, { paymentId: String(i.fatura_id || ""), billing: BILL[String(i.pagamento) as "PIX"] ?? "PIX" });
  }
  return fail("Ferramenta desconhecida.");
}
