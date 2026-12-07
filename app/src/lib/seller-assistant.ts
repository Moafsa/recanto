// Pérola como auxiliar do VENDEDOR (e do administrador): clientes, faturas e grupos de visitação.
// Autorização sempre no servidor: vendedor só mexe no que é dele (grupos com seu sellerId, clientes vinculados a ele).
import { db } from "./db";
import { brl } from "./park";
import { phoneVariants, normalizePhone } from "./phone";
import { cpfValid } from "./rules";
import { addMembers, describeGroup, groupUrl, newGroup, setGroupDeal, totals, LOCKED, lockedMsg, MAX_GROUP } from "./groups";
import { cancelExtra, createExtra, sellerOfPhone } from "./extras";
import type { BillingType } from "./asaas";
import { cancelLink, createLink, dropFullInvoice, recordCounter, refreshGroup } from "./group-pay";
import { contractTitle, invoiceFor, myInvoices, type R } from "./actions";
import { logActivity } from "./crm";
import { audit } from "./notices";
import { issueLink, listGate } from "./gate";
import { upsertUser } from "./session";
import { ensureSellerUser, sellerAccessUrl, sellerOfUser } from "./sellers";
import { getConfig } from "./config";
import { reassignGroup, reassignPass } from "./reassign";
import { brtDate, parseBrt, fmtBrt } from "./time";
import { payStatus, titleStatus } from "./labels";

export type AssistActor = { userId: string | null; isAdmin: boolean; sellerId?: string | null };
type Tool = { name: string; description: string; schema: Record<string, unknown> };
const S = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const str = (description?: string) => ({ type: "string", description });
const CONF = { type: "boolean", description: "true SOMENTE depois de o vendedor/administrador confirmar claramente" };
const GID = str("id do grupo (de grupo_ver/grupo_criar). Vazio = o último grupo aberto desta pessoa");
const PAG = { type: "string", enum: ["PIX", "BOLETO", "CARTAO"] };
const BILL = { PIX: "PIX", BOLETO: "BOLETO", CARTAO: "CREDIT_CARD" } as const;

export const groupTools: Tool[] = [
  { name: "grupo_criar", description: "Cria um grupo de visitação (excursão, empresa, igreja, escola...) com lista de pessoas vazia. Devolve o link ÚNICO da lista, que o organizador compartilha com os integrantes.", schema: S({ nome: str("nome do grupo"), data_visita: str("AAAA-MM-DD (opcional)"), observacao: str(), ingresso: { type: "string", enum: ["PARQUE_PISCINA", "PARQUE"], description: "tipo de ingresso do grupo inteiro; só PARQUE se a pessoa disser que o grupo não vai usar a piscina (e só quando a tabela tiver os dois ingressos)" } }, ["nome"]) },
  { name: "grupo_atualizar", description: "Muda nome, data da visita ou observação de um grupo.", schema: S({ grupo_id: GID, nome: str(), data_visita: str("AAAA-MM-DD"), observacao: str() }) },
  { name: "grupo_adicionar_pessoas", description: `Cadastra pessoas na lista do grupo (até ${MAX_GROUP}). Extraia você mesma os nomes do texto, da transcrição de áudio ou da foto/PDF da lista que a pessoa enviou. Telefone é opcional. Marque criança quando a lista disser (criança, menor, filho pequeno ou idade baixa).`, schema: S({ grupo_id: GID, pessoas: { type: "array", items: S({ nome: str(), telefone: str("com DDD, se houver"), tipo: { type: "string", enum: ["ADULTO", "CRIANCA"] } }, ["nome"]) } }, ["pessoas"]) },
  { name: "grupo_remover_pessoa", description: "Remove uma pessoa da lista (pelo número da lista ou pelo nome). Peça confirmação.", schema: S({ grupo_id: GID, pessoa: str("número (n) ou nome exato"), confirmado: CONF }, ["pessoa", "confirmado"]) },
  { name: "grupo_ver", description: "Mostra um grupo (pessoas, total, situação da fatura, link da lista e quantos já entraram). Sem grupo_id e com vários grupos, lista os últimos.", schema: S({ grupo_id: GID }) },
  { name: "grupo_precos", description: "Altera o valor por adulto/criança ou o desconto do grupo (promoção, negociação). SÓ o administrador pode. Valores em reais.", schema: S({ grupo_id: GID, valor_adulto: { type: "number" }, valor_crianca: { type: "number" }, desconto_total: { type: "number", description: "abatimento em reais sobre o total" }, confirmado: CONF }, ["confirmado"]) },
  { name: "grupo_gerar_fatura", description: "Gera a fatura ÚNICA do grupo (PIX, boleto ou cartão) em nome de um responsável. Exige nome e CPF/CNPJ do responsável e confirmação do total. Se a lista mudar depois, gere de novo.", schema: S({ grupo_id: GID, responsavel_nome: str(), responsavel_cpf: str("CPF ou CNPJ"), pagamento: PAG, confirmado: CONF }, ["responsavel_nome", "responsavel_cpf", "pagamento", "confirmado"]) },
];
export const invoiceTools: Tool[] = [
  { name: "grupo_valor_fechado", description: "Registra o VALOR FECHADO negociado para um grupo (substitui o cálculo por pessoa e não muda com a lista). Cancela a fatura em aberto, se houver. remover=true volta ao preço por pessoa.", schema: S({ grupo_id: GID, valor: { type: "number", description: "valor da visita em reais, SEM a taxa de rolha" }, remover: { type: "boolean" }, confirmado: CONF }, ["confirmado"]) },
  { name: "grupo_rolha", description: "Inclui ou tira a taxa de rolha (uma por grupo) da fatura do grupo.", schema: S({ grupo_id: GID, incluir: { type: "boolean" }, confirmado: CONF }, ["incluir", "confirmado"]) },
  { name: "avulsa_gerar", description: "Gera uma fatura AVULSA de valor livre (aluguel, pacote negociado, sinal, só a taxa de rolha...). Não serve para título, parcela nem para o grupo que já tem lista (use grupo_valor_fechado).", schema: S({
    nome: str("nome de quem vai pagar"), cpf_cnpj: str(), telefone: str("WhatsApp do cliente com DDD, se houver"), descricao: str("o que está sendo cobrado"),
    valor: { type: "number", description: "em reais, SEM a taxa de rolha (0 se for só a rolha)" }, incluir_rolha: { type: "boolean" }, data: str("AAAA-MM-DD a que a cobrança se refere (padrão: hoje)"), pagamento: PAG,
    vendedor: str("SÓ administrador: vendedor que recebe a comissão (opcional)"), confirmado: CONF }, ["nome", "cpf_cnpj", "descricao", "valor", "pagamento", "confirmado"]) },
  { name: "avulsa_listar", description: "Lista as últimas faturas avulsas (vendedor: só as dele), com situação e link.", schema: S({}) },
  { name: "avulsa_cancelar", description: "Cancela uma fatura avulsa ainda não paga (id de avulsa_listar).", schema: S({ fatura_id: str(), confirmado: CONF }, ["fatura_id", "confirmado"]) },
];
export const payTools: Tool[] = [
  { name: "grupo_conta", description: "Mostra a conta do grupo: total, recebido, falta, lançamentos (com id) e quem já está pago.", schema: S({ grupo_id: GID }) },
  { name: "grupo_receber_balcao", description: "Registra pagamento JÁ RECEBIDO no parque (dinheiro, maquininha ou PIX direto) para o grupo, inteiro ou uma parte.", schema: S({ grupo_id: GID, valor: { type: "number", description: "em reais" }, forma: { type: "string", enum: ["DINHEIRO", "DEBITO", "CREDITO", "PIX_DIRETO"] }, quem_pagou: str(), pessoas: { type: "array", items: { type: "string" }, description: "nomes ou números da lista das pessoas cobertas (opcional)" }, confirmado: CONF }, ["valor", "forma", "quem_pagou", "confirmado"]) },
  { name: "grupo_link_parte", description: "Gera um link do Asaas para alguém pagar UMA PARTE do grupo (para o total/saldo inteiro use grupo_gerar_fatura).", schema: S({ grupo_id: GID, valor: { type: "number", description: "em reais" }, quem_paga: str("nome"), cpf_cnpj: str(), pagamento: PAG, pessoas: { type: "array", items: { type: "string" }, description: "nomes ou números da lista (opcional)" }, confirmado: CONF }, ["valor", "quem_paga", "cpf_cnpj", "pagamento", "confirmado"]) },
  { name: "grupo_cancelar_link", description: "Cancela um link de pagamento em aberto do grupo (id de grupo_conta).", schema: S({ grupo_id: GID, pagamento_id: str(), confirmado: CONF }, ["pagamento_id", "confirmado"]) },
];
export const clientTools: Tool[] = [
  { name: "cliente_cadastrar", description: "Cadastra um cliente/interessado (lead) vinculado a quem pede. Se o telefone já existir, só atualiza.", schema: S({ nome: str(), telefone: str("com DDD"), interesse: { type: "string", enum: ["TITULO", "DIARIA", "FESTA", "CAMPING", "OUTRO"] }, observacao: str() }, ["nome", "telefone"]) },
  { name: "cliente_contratar_titulo", description: "Contrata o título de sócio PARA um cliente (cria cadastro, título, dependentes e gera a cobrança). Exige todos os dados e confirmação clara do plano e da forma de pagamento. O cliente fica vinculado ao vendedor.", schema: S({
    nome: str("nome completo do titular"), cpf: str(), telefone: str("WhatsApp do titular com DDD"), parcelas: { type: "integer", enum: [3, 6, 12] }, pagamento: { type: "string", enum: ["PIX", "PIX_AUTOMATICO", "BOLETO", "CARTAO"] },
    dependentes: { type: "array", items: S({ nome: str(), parentesco: { type: "string", enum: ["SPOUSE", "CHILD", "FATHER", "MOTHER", "IN_LAW"] }, nascimento: str("AAAA-MM-DD"), cpf: str() }, ["nome", "parentesco", "nascimento", "cpf"]) }, confirmado: CONF }, ["nome", "cpf", "telefone", "parcelas", "pagamento", "confirmado"]) },
  { name: "cliente_situacao", description: "Situação de um sócio/cliente: se está tudo certo ou se tem PENDÊNCIA (entrada não paga, parcelas vencidas, dias de atraso, próxima parcela). Busca por NOME (um primeiro nome já basta, sem acento) ou telefone, só entre os clientes do vendedor (o administrador vê todos). Sem CPF.", schema: S({ busca: str("nome ou telefone do cliente") }, ["busca"]) },
  { name: "cliente_faturas", description: "Lista as cobranças de um cliente (pelo telefone) com os links de pagamento.", schema: S({ telefone: str(), incluir_pagas: { type: "boolean" } }, ["telefone"]) },
  { name: "cliente_gerar_fatura", description: "Gera o link de pagamento de uma cobrança do cliente que está sem fatura (semFatura=true em cliente_faturas).", schema: S({ telefone: str(), fatura_id: str(), pagamento: PAG }, ["telefone", "fatura_id", "pagamento"]) },
];

export const selfTools: Tool[] = [
  { name: "meus_links", description: "Envia ao VENDEDOR os links dele: o link logado (entra no sistema com funil, conversas e tarefas), o link de venda (cliente se cadastra sozinho) e o de indicação do site. Use quando ele pedir o link de acesso/login/painel ou os links de venda.", schema: S({}) },
];
const VEND = str("nome (ou parte do nome) ou WhatsApp do vendedor");
export const delegateTools: Tool[] = [
  { name: "diarias_listar", description: "Lista as diárias vendidas num dia (id, família, valor, vendedor atual).", schema: S({ data: str("AAAA-MM-DD (padrão: hoje)") }) },
  { name: "venda_mover", description: "Passa uma DIÁRIA (id de diarias_listar) ou um GRUPO (id de grupo_ver) para outro vendedor, junto com a comissão ainda não paga.", schema: S({ tipo: { type: "string", enum: ["DIARIA", "GRUPO"] }, id: str(), vendedor: str("nome ou WhatsApp do vendedor; 'nenhum' tira o vendedor"), confirmado: CONF }, ["tipo", "id", "vendedor", "confirmado"]) },
  { name: "link_porteiro", description: "Só o administrador. Sem 'porteiro': lista os porteiros ativos. Com 'porteiro' (nome): gera um LINK NOVO de acesso à portaria, válido por 90 dias, e devolve o link. O link anterior desse porteiro deixa de funcionar (o celular dele precisa abrir o novo). Exige confirmado=true depois de um 'sim' claro.", schema: S({ porteiro: str("nome do porteiro, ex.: Gelci"), confirmado: CONF }, []) },
  { name: "vendedores_listar", description: "Lista os vendedores ativos (nome, WhatsApp, quantos clientes). Use antes de delegar se houver dúvida de quem é.", schema: S({}) },
  { name: "delegar_cliente", description: "Passa um cliente/lead (pelo telefone) para um vendedor: ele passa a ver o cliente no funil e nas conversas, e comissiona as compras futuras. Se o cliente já é de outro vendedor, só troque com pedido claro do administrador (confirmado=true).", schema: S({ telefone: str("WhatsApp do cliente"), vendedor: VEND, confirmado: CONF }, ["telefone", "vendedor", "confirmado"]) },
  { name: "tarefas_abertas", description: "Lista as tarefas em aberto (com id) para escolher quais delegar.", schema: S({ busca: str("filtra pelo texto, opcional") }) },
  { name: "delegar_tarefas", description: "Delega tarefas a um vendedor: reatribui tarefas existentes (ids de tarefas_abertas) e/ou cria tarefas novas para ele. Tarefa ligada a um cliente: use com_cliente=true para também passar o cliente ao vendedor (só se o cliente ainda não tem vendedor).", schema: S({
    vendedor: VEND, tarefa_ids: { type: "array", items: { type: "string" } },
    novas: { type: "array", items: S({ texto: str(), prazo: str("AAAA-MM-DD ou AAAA-MM-DDTHH:mm (Brasília), opcional"), telefone_cliente: str("lead/cliente ligado à tarefa, opcional") }, ["texto"]) },
    com_cliente: { type: "boolean" }, confirmado: CONF }, ["vendedor", "confirmado"]) },
];
export const assistantToolNames = [...payTools, ...groupTools, ...invoiceTools, ...clientTools, ...selfTools, ...delegateTools].map((t) => t.name);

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

/** Vendedor ativo por nome (parcial, sem acento) ou telefone; ambíguo ou inexistente devolve a mensagem de erro. */
async function findSeller(q: string): Promise<{ seller: Awaited<ReturnType<typeof db.seller.findFirst>> } | { error: string }> {
  const sellers = await db.seller.findMany({ where: { active: true } });
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const digits = q.replace(/\D/g, "");
  const hits = digits.length >= 8
    ? sellers.filter((s) => s.phone && phoneVariants(normalizePhone(digits) || digits).some((v) => v === s.phone || `55${s.phone}` === v))
    : sellers.filter((s) => norm(s.name).includes(norm(q)));
  if (hits.length === 1) return { seller: hits[0] };
  return { error: hits.length ? `Mais de um vendedor com esse nome: ${hits.map((h) => h.name).join(", ")}. Peça o nome completo.` : "Não achei esse vendedor ativo. Use vendedores_listar." };
}

export async function runAssistantTool(name: string, i: Record<string, any>, a: AssistActor, ctx: { channel: string; phone?: string | null }): Promise<R> {
  if (!a.isAdmin && !a.sellerId) return fail("Sem permissão.");
  const who = a.userId ?? null;

  if (name === "meus_links") {
    if (!a.sellerId) return fail("Só o vendedor tem esses links. Para um vendedor, use o painel (Admin → Vendedores).");
    const s = await db.seller.findUnique({ where: { id: a.sellerId } });
    if (!s || !s.active) return fail("Seu cadastro de vendedor está inativo. Fale com o administrador.");
    const base = ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
    return ok("Links do vendedor. O link logado é PESSOAL: avise para não compartilhar (quem tem o link entra como ele).", {
      linkLogado: await sellerAccessUrl(s.id), linkDeVenda: `${base}/v/${s.code}/cadastro`, linkDeIndicacaoDoSite: `${base}/v/${s.code}`,
    });
  }
  if (name === "link_porteiro") {
    if (!a.isAdmin || !a.userId) return fail("Só o administrador gera o link da portaria.");
    const q = String(i.porteiro || "").trim();
    const gate = (await listGate()).filter((g) => g.active);
    if (!q) return ok(gate.length ? "Porteiros ativos. Pergunte para qual gerar o link." : "Nenhum porteiro ativo. Crie em Configurações → Acesso da portaria.", gate.map((g) => ({ nome: g.name, ultimoAcesso: g.lastUsedAt ? g.lastUsedAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca" })));
    const nm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const hits = gate.filter((g) => nm(g.name).includes(nm(q)));
    if (hits.length !== 1) return fail(hits.length ? `Mais de um porteiro com esse nome: ${hits.map((h) => h.name).join(", ")}. Peça o nome completo.` : `Não achei o porteiro "${q}". Ativos: ${gate.map((g) => g.name).join(", ") || "nenhum"}.`);
    if (i.confirmado !== true) return fail(`Falta a confirmação. Avise o administrador que o link novo de ${hits[0].name} substitui o atual (o celular dela/dele precisa abrir o novo) e peça um 'sim'.`);
    const r = await issueLink(hits[0].id, a.userId);
    await audit({ actorId: a.userId, channel: ctx.channel, action: "PORTEIRO_NOVO_LINK", detail: `${hits[0].name} (via assistente)` });
    return ok(`Link novo da portaria de ${hits[0].name}, válido até ${r.expiresAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}. É PESSOAL: envie só para ${hits[0].name} e não compartilhe. O link anterior foi desativado.`, { link: r.url });
  }
  if (name === "diarias_listar" || name === "venda_mover") {
    if (!a.isAdmin) return fail("Só o administrador move vendas entre vendedores.");
    if (name === "diarias_listar") {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(i.data || "")) ? String(i.data) : brtDate();
      const ps = await db.dayPass.findMany({ where: { date }, orderBy: { createdAt: "desc" }, take: 40, include: { people: { select: { id: true } } } });
      const names = new Map((await db.seller.findMany({ select: { id: true, name: true } })).map((s) => [s.id, s.name]));
      return ok(ps.length ? `Diárias de ${date} (até 40)` : `Nenhuma diária em ${date}.`, ps.map((p) => ({ id: p.id, familia: p.holderName, pessoas: p.people.length, valor: brl(p.totalCents), hora: p.createdAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }), vendedor: p.sellerId ? names.get(p.sellerId) ?? null : null })));
    }
    if (i.confirmado !== true) return fail("Falta a confirmação clara do administrador. Diga qual venda vai para quem e peça um 'sim'.");
    let sellerId: string | null = null;
    if (!/^(nenhum|sem vendedor|ninguem|ninguém)$/i.test(String(i.vendedor || "").trim())) { const f = await findSeller(String(i.vendedor || "")); if ("error" in f) return fail(f.error); sellerId = f.seller!.id; }
    const actor = { userId: who, name: "Administrador (Pérola)" };
    const r = i.tipo === "GRUPO" ? await reassignGroup(String(i.id || ""), sellerId, actor) : await reassignPass(String(i.id || ""), sellerId, actor);
    return r.ok ? ok(r.message) : fail(r.message);
  }
  if (name === "vendedores_listar" || name === "delegar_cliente" || name === "tarefas_abertas" || name === "delegar_tarefas") {
    if (!a.isAdmin) return fail("Só o administrador delega clientes e tarefas.");
    if (name === "vendedores_listar") {
      const ss = await db.seller.findMany({ where: { active: true }, orderBy: { name: "asc" } });
      const counts = await db.lead.groupBy({ by: ["sellerId"], where: { sellerId: { not: null } }, _count: true });
      return ok("Vendedores ativos", ss.map((s) => ({ nome: s.name, whatsapp: s.phone, clientes: counts.find((c) => c.sellerId === s.id)?._count ?? 0 })));
    }
    if (name === "tarefas_abertas") {
      const q = String(i.busca || "").trim();
      const ts = await db.task.findMany({ where: { doneAt: null, ...(q ? { text: { contains: q, mode: "insensitive" as const } } : {}) }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }], take: 30, include: { lead: { select: { name: true, phone: true, sellerId: true } } } });
      const names = new Map((await db.seller.findMany({ select: { id: true, name: true } })).map((s) => [s.id, s.name]));
      return ok(ts.length ? "Tarefas em aberto (até 30)" : "Nenhuma tarefa em aberto.", ts.map((t) => ({ id: t.id, texto: t.text, prazo: t.dueAt, cliente: t.lead ? t.lead.name || t.lead.phone : null, vendedorDoCliente: t.lead?.sellerId ? names.get(t.lead.sellerId) ?? null : null })));
    }
    if (i.confirmado !== true) return fail("Falta a confirmação clara do administrador. Repita o que vai delegar e peça um 'sim'.");
    const f = await findSeller(String(i.vendedor || ""));
    if ("error" in f) return fail(f.error);
    const seller = f.seller!;
    if (name === "delegar_cliente") {
      const phone = normalizePhone(String(i.telefone || ""));
      if (!phone) return fail("Telefone do cliente inválido.");
      const leads = await db.lead.findMany({ where: { phone: { in: phoneVariants(phone) } } });
      const users = await db.user.findMany({ where: { phone: { in: phoneVariants(phone) }, role: { in: ["MEMBER"] } } });
      if (!leads.length && !users.length) return fail("Não achei cliente com esse telefone. Cadastre antes (cliente_cadastrar) ou confira o número.");
      await db.lead.updateMany({ where: { id: { in: leads.map((l) => l.id) } }, data: { sellerId: seller.id } });
      await db.user.updateMany({ where: { id: { in: users.map((u) => u.id) } }, data: { sellerId: seller.id } });
      for (const l of leads) await logActivity(l.id, "SYSTEM", `Cliente delegado ao vendedor ${seller.name} (via Pérola).`, a.userId ?? undefined);
      await audit({ actorId: a.userId, channel: ctx.channel, action: "CLIENTE_DELEGADO", detail: `${phone} → ${seller.name}` });
      return ok(`Cliente delegado a ${seller.name}. Ele passa a ver o cliente no funil e nas conversas; as compras futuras comissionam para ele.`, { leads: leads.length, cadastros: users.length });
    }
    // delegar_tarefas
    const assigneeId = await ensureSellerUser(seller);
    const notes: string[] = [];
    let moved = 0, created = 0;
    const ids: string[] = Array.isArray(i.tarefa_ids) ? i.tarefa_ids.map(String).slice(0, 50) : [];
    if (ids.length) {
      const ts = await db.task.findMany({ where: { id: { in: ids }, doneAt: null }, include: { lead: { select: { id: true, name: true, sellerId: true } } } });
      for (const t of ts) {
        await db.task.update({ where: { id: t.id }, data: { assigneeId } });
        moved++;
        if (t.lead && t.lead.sellerId !== seller.id) {
          if (i.com_cliente === true && !t.lead.sellerId) { await db.lead.update({ where: { id: t.lead.id }, data: { sellerId: seller.id } }); notes.push(`Cliente ${t.lead.name ?? ""} também passou para ${seller.name}.`); }
          else notes.push(`A tarefa "${t.text.slice(0, 40)}" é de um cliente que ${t.lead.sellerId ? "é de outro vendedor" : "ainda não é do vendedor"}: ele vê a tarefa, mas não a ficha do cliente.`);
        }
      }
      if (ts.length < ids.length) notes.push(`${ids.length - ts.length} id(s) não encontrado(s) ou já concluído(s).`);
    }
    for (const n of Array.isArray(i.novas) ? i.novas.slice(0, 30) : []) {
      const text = String(n?.texto || "").trim().slice(0, 300);
      if (text.length < 2) continue;
      const dueAt = n.prazo ? (String(n.prazo).includes("T") ? parseBrt(String(n.prazo)) : parseBrt(String(n.prazo), true)) : null;
      let leadId: string | null = null;
      if (n.telefone_cliente) {
        const ph = normalizePhone(String(n.telefone_cliente));
        const lead = ph ? await db.lead.findFirst({ where: { phone: { in: phoneVariants(ph) } } }) : null;
        if (lead) {
          leadId = lead.id;
          if (!lead.sellerId && i.com_cliente === true) await db.lead.update({ where: { id: lead.id }, data: { sellerId: seller.id } });
          else if (lead.sellerId !== seller.id) notes.push(`Tarefa "${text.slice(0, 40)}": o cliente não é do vendedor (ele não verá a ficha).`);
        } else notes.push(`Cliente ${n.telefone_cliente} não encontrado: tarefa criada sem vínculo.`);
      }
      await db.task.create({ data: { text, dueAt, leadId, assigneeId, createdById: a.userId } });
      created++;
    }
    if (!moved && !created) return fail("Nada para delegar: informe ids de tarefas_abertas e/ou tarefas novas.");
    await audit({ actorId: a.userId, channel: ctx.channel, action: "TAREFAS_DELEGADAS", detail: `${seller.name}: ${moved} reatribuída(s), ${created} nova(s)` });
    return ok(`${moved} tarefa(s) reatribuída(s) e ${created} criada(s) para ${seller.name}. Ele vê em "Tarefas" ao entrar no sistema.`, { avisos: notes });
  }

  if (name.startsWith("avulsa_")) {
    if (name === "avulsa_listar") {
      const xs = await db.extraInvoice.findMany({ where: a.isAdmin ? {} : { sellerId: a.sellerId! }, orderBy: { createdAt: "desc" }, take: 15 });
      return ok(xs.length ? "Últimas faturas avulsas" : "Nenhuma fatura avulsa ainda.", xs.map((x) => ({ id: x.id, nome: x.name, descricao: x.description, valor: brl(x.invoiceCents), rolha: x.corkageCents ? brl(x.corkageCents) : null, situacao: x.status === "PAID" ? "paga" : x.status === "CANCELLED" ? "cancelada" : "em aberto", data: x.date, link: x.invoiceUrl })));
    }
    if (i.confirmado !== true) return fail("Falta a confirmação clara. Repita os dados da cobrança e peça um 'sim'.");
    if (name === "avulsa_cancelar") {
      const x = await db.extraInvoice.findUnique({ where: { id: String(i.fatura_id || "") } });
      if (!x || (!a.isAdmin && x.sellerId !== a.sellerId)) return fail("Não achei essa fatura entre as suas.");
      const r = await cancelExtra(x.id);
      if (!r.ok) return fail(r.message);
      await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "AVULSA_CANCELADA", detail: `${x.id} ${x.name} ${x.invoiceCents}` });
      return ok("Fatura cancelada.");
    }
    if (name !== "avulsa_gerar") return fail("Ação desconhecida.");
    const doc = String(i.cpf_cnpj || "").replace(/\D/g, "");
    if (!(doc.length === 14 || (doc.length === 11 && cpfValid(doc)))) return fail("CPF/CNPJ de quem vai pagar é inválido.");
    const nm = String(i.nome || "").trim();
    if (nm.length < 3) return fail("Informe o nome de quem vai pagar.");
    const value = Number(i.valor);
    if (!Number.isFinite(value) || value < 0) return fail("Informe o valor em reais.");
    const desc = String(i.descricao || "").trim();
    if (/rolha/i.test(desc) && i.incluir_rolha !== true) return fail("Para cobrar a taxa de rolha use incluir_rolha=true, e deixe em 'valor' só o que não é rolha (0 se for apenas a rolha).");
    const phone = i.telefone ? normalizePhone(String(i.telefone)) : null;
    if (i.telefone && !phone) return fail("Telefone do cliente inválido (use DDD).");
    const owner = await sellerOfPhone(phone);
    let sellerId: string | null = a.isAdmin ? owner : a.sellerId!;
    if (!a.isAdmin && owner && owner !== a.sellerId) return fail("Este cliente já é de outro vendedor.");
    if (a.isAdmin && i.vendedor) { const f = await findSeller(String(i.vendedor)); if ("error" in f) return fail(f.error); sellerId = f.seller!.id; }
    try {
      const r = await createExtra({ name: nm, cpfCnpj: doc, phone, description: desc, valueCents: Math.round(value * 100), corkage: i.incluir_rolha === true, date: i.data, billing: (BILL[String(i.pagamento) as "PIX"] ?? "PIX") as BillingType, sellerId, createdById: who });
      if (!r.ok) return fail(r.message);
      const x = r.invoice;
      if (!r.reused) await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "AVULSA_CRIADA", detail: `${x.id} ${x.name} "${x.description}" valor ${x.valueCents} rolha ${x.corkageCents}` });
      const seller = x.sellerId ? await db.seller.findUnique({ where: { id: x.sellerId }, select: { name: true } }) : null;
      return ok(r.reused ? "Essa mesma fatura já estava em aberto: segue o link (não criei outra)." : "Fatura avulsa criada.", { link: x.invoiceUrl, valorTotal: brl(x.invoiceCents), taxaDeRolha: x.corkageCents ? brl(x.corkageCents) : null, comissao: seller && r.commissionCents > 0 ? `${brl(r.commissionCents)} para ${seller.name} quando for paga (a rolha não comissiona)` : "esta cobrança não gera comissão" });
    } catch (e) { console.error("[avulsa]", e instanceof Error ? e.message : e); return fail("Não consegui gerar a fatura no Asaas agora. Confira o CPF/CNPJ e tente de novo."); }
  }

  if (name === "grupo_criar") {
    if (String(i.nome || "").trim().length < 2) return fail("Informe o nome do grupo.");
    const g = await newGroup({ name: String(i.nome), visitDate: i.data_visita, note: i.observacao, sellerId: a.isAdmin ? null : a.sellerId, createdById: who, pool: i.ingresso !== "PARQUE" });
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
    if (["grupo_conta", "grupo_receber_balcao", "grupo_link_parte", "grupo_cancelar_link"].includes(name)) {
      const view = async () => describeGroup(g.id).then((d) => d && { grupo: d.nome, total: d.total, pago: d.pago, falta: d.saldo, situacao: d.situacao, pagamentos: d.pagamentos, pessoas: d.pessoas.slice(0, 80).map((p) => ({ n: p.n, nome: p.nome, pagamento: p.pagamento })) });
      if (name === "grupo_conta") return ok("Conta do grupo", await view());
      if (i.confirmado !== true) return fail("Falta a confirmação clara. Repita valor, forma e quem está pagando e peça um 'sim'.");
      const seller = a.sellerId ? await db.seller.findUnique({ where: { id: a.sellerId }, select: { name: true, userId: true, canReceive: true } }) : null;
      if (name === "grupo_receber_balcao" && !a.isAdmin && !seller?.canReceive) return fail("O administrador não liberou a baixa de pagamento para este vendedor. Ofereça um link de pagamento (grupo_link_parte), ou o cliente paga na portaria, ou peça a liberação ao administrador.");
      const actor = { userId: who ?? seller?.userId ?? null, name: a.isAdmin ? "Administrador (Pérola)" : `${seller?.name ?? "Vendedor"} (vendedor, via Pérola)` };
      if (name === "grupo_cancelar_link") {
        const p = await db.groupPayment.findUnique({ where: { id: String(i.pagamento_id || "") } });
        if (!p || p.groupId !== g.id) return fail("Não achei esse link neste grupo (veja grupo_conta).");
        const r = await cancelLink(p.id, actor);
        return r.ok ? ok("Link cancelado.", await view()) : fail(r.message);
      }
      const ms = await db.groupMember.findMany({ where: { groupId: g.id }, orderBy: { createdAt: "asc" } });
      const ids: string[] = [];
      for (const raw of Array.isArray(i.pessoas) ? i.pessoas.map((x: unknown) => String(x).trim()).filter(Boolean) : []) {
        const hits = /^\d+$/.test(raw) ? [ms[Number(raw) - 1]].filter(Boolean) : ms.filter((x) => x.name.toLowerCase() === raw.toLowerCase());
        const found = hits.length ? hits : ms.filter((x) => x.name.toLowerCase().includes(raw.toLowerCase()));
        if (found.length !== 1) return fail(found.length ? `Há mais de uma pessoa para "${raw}": peça o número na lista.` : `Não achei "${raw}" na lista.`);
        ids.push(found[0].id);
      }
      const cents = typeof i.valor === "number" && Number.isFinite(i.valor) ? Math.round(i.valor * 100) : 0;
      if (name === "grupo_receber_balcao") {
        const r = await recordCounter({ groupId: g.id, cents, method: i.forma, payerName: String(i.quem_pagou || ""), memberIds: ids }, actor);
        return r.ok ? ok("Recebimento registrado.", await view()) : fail(r.message);
      }
      const doc = String(i.cpf_cnpj || "").replace(/\D/g, "");
      if (!(doc.length === 14 || (doc.length === 11 && cpfValid(doc)))) return fail("CPF/CNPJ de quem vai pagar é inválido.");
      const nm = String(i.quem_paga || "").trim();
      if (nm.length < 3) return fail("Informe o nome de quem vai pagar.");
      const r = await createLink({ groupId: g.id, cents, payerName: nm, cpfCnpj: doc, billing: (BILL[String(i.pagamento) as "PIX"] ?? "PIX") as BillingType, memberIds: ids }, actor);
      return r.ok ? ok("Link da parte gerado. A baixa é automática quando for pago.", { link: r.url, valor: brl(r.grossCents), taxaDoCartaoIncluida: r.feeCents ? brl(r.feeCents) : null }) : fail(r.message);
    }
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
      if (LOCKED.includes(g.status)) return fail(lockedMsg(g.status));
      const ms = await db.groupMember.findMany({ where: { groupId: g.id }, orderBy: { createdAt: "asc" } });
      const ref = String(i.pessoa || "").trim();
      const m = /^\d+$/.test(ref) ? ms[Number(ref) - 1] : ms.find((x) => x.name.toLowerCase() === ref.toLowerCase());
      if (!m) return fail("Não achei essa pessoa na lista.");
      if (m.paymentId) return fail("Esta pessoa tem pagamento ou link lançado: cancele o link antes (estorno de balcão é com o administrador).");
      await db.groupMember.delete({ where: { id: m.id } });
      await refreshGroup(g.id);
      return ok(`${m.name} removido(a). Se o total mudou, uma fatura do saldo em aberto é cancelada: confira com grupo_conta.`);
    }
    if (name === "grupo_valor_fechado" || name === "grupo_rolha") {
      if (i.confirmado !== true) return fail("Falta a confirmação clara. Repita o valor e peça um 'sim'.");
      if (name === "grupo_valor_fechado" && i.remover !== true && !(typeof i.valor === "number" && i.valor > 0)) return fail("Informe o valor fechado em reais.");
      const r = await setGroupDeal(g.id, name === "grupo_rolha" ? { corkage: i.incluir === true } : { fixedCents: i.remover === true ? null : Math.round(i.valor * 100) });
      if (!r.ok) return fail(r.message);
      await audit({ actorId: who ?? undefined, channel: ctx.channel, action: name === "grupo_rolha" ? "GRUPO_ROLHA" : "GRUPO_VALOR_FECHADO", detail: `${g.id} ${g.name}: ${name === "grupo_rolha" ? i.incluir : i.remover ? "removido" : i.valor}` });
      return ok(`${r.changed ? "Valor atualizado." : "Já estava assim."}${r.cancelledInvoice ? " A fatura anterior foi cancelada: gere a nova." : ""}`, await describeGroup(g.id));
    }
    if (name === "grupo_precos") {
      if (!a.isAdmin) return fail("Só o administrador altera os valores do grupo. Peça para o administrador.");
      if (i.confirmado !== true) return fail("Falta a confirmação clara do administrador.");
      const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000 ? Math.round(v * 100) : undefined);
      const data = { adultCents: cents(i.valor_adulto), childCents: cents(i.valor_crianca), discountCents: cents(i.desconto_total) };
      if (LOCKED.includes(g.status)) return fail(lockedMsg(g.status));
      if (!(await dropFullInvoice(g.id))) return fail("Não consegui cancelar a cobrança em aberto no Asaas. Nada foi alterado.");
      await db.group.update({ where: { id: g.id }, data });
      await refreshGroup(g.id);
      await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "GRUPO_PRECOS", detail: `${g.id}: ${JSON.stringify(data)}` });
      return ok("Valores atualizados. Se havia fatura do saldo com outro valor, ela foi cancelada: gere de novo.", await describeGroup(g.id));
    }
    if (name === "grupo_gerar_fatura") {
      if (i.confirmado !== true) return fail("Falta a confirmação do total. Mostre o total e peça um 'sim'.");
      const doc = String(i.responsavel_cpf || "").replace(/\D/g, "");
      if (!(doc.length === 14 || (doc.length === 11 && cpfValid(doc)))) return fail("CPF/CNPJ do responsável inválido.");
      const nm = String(i.responsavel_nome || "").trim();
      if (nm.length < 3) return fail("Informe o nome do responsável.");
      const r = await createLink({ groupId: g.id, payerName: nm, cpfCnpj: doc, billing: (BILL[String(i.pagamento) as "PIX"] as BillingType) ?? "PIX", full: true }, { userId: who, name: a.isAdmin ? "Administrador (Pérola)" : "Vendedor (via Pérola)" });
      if (!r.ok) return fail(r.message);
      await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "GRUPO_FATURA", detail: `${g.id} ${r.grossCents}` });
      return ok(r.reused ? "Este grupo já tinha fatura com o mesmo valor." : "Fatura do grupo gerada (valor que falta pagar).", { link: r.url, valor: brl(r.grossCents), taxaDoCartaoIncluida: r.feeCents ? brl(r.feeCents) : null, linkDaLista: await groupUrl(g.token) });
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
      installments: Number(i.parcelas), name: String(i.nome || ""), cpf: String(i.cpf || ""), billing: i.pagamento === "PIX_AUTOMATICO" ? "PIX_AUTOMATICO" : BILL[String(i.pagamento) as "PIX"] ?? "PIX",
      dependents: (Array.isArray(i.dependentes) ? i.dependentes : []).map((d: any) => ({ name: String(d.nome || ""), relation: d.parentesco, birthDate: String(d.nascimento || ""), cpf: String(d.cpf || "") })),
    });
    if (r.ok) await audit({ actorId: who ?? undefined, channel: ctx.channel, action: "VENDEDOR_CONTRATOU", detail: `cliente ${u.id}` });
    return r;
  }
  if (name === "cliente_situacao") {
    const q = String(i.busca || "").trim();
    if (q.length < 3) return fail("Informe o nome (ou o telefone) do cliente.");
    const digits = q.replace(/\D/g, "");
    const nm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const withTitles = { titles: { where: { status: { not: "CANCELLED" } }, orderBy: { number: "asc" as const }, include: { payments: { orderBy: { dueDate: "asc" as const } } } } };
    let users = digits.length >= 8
      ? await db.user.findMany({ where: { phone: { in: phoneVariants(normalizePhone(q) || digits) } }, take: 12, include: withTitles })
      : [];
    if (digits.length < 8) {
      // busca sem acento e sem diferenciar maiúsculas (a voz transcrita costuma errar acento/grafia): todas as palavras precisam aparecer no nome
      const all = await db.user.findMany({ where: { titles: { some: { status: { not: "CANCELLED" } } } }, take: 600, include: withTitles });
      const words = nm(q).split(/\s+/).filter((w) => w.length > 1);
      users = all.filter((u) => words.every((w) => nm(u.name || "").includes(w)));
      // grafia aproximada (voz transcrita): cada palavra tem de ficar a no máximo 1 letra (2 se longa) de alguma palavra do nome
      const lev = (x: string, y: string) => { const d = Array.from({ length: x.length + 1 }, (_, r) => [r, ...Array(y.length).fill(0)]); for (let c = 1; c <= y.length; c++) d[0][c] = c; for (let r = 1; r <= x.length; r++) for (let c = 1; c <= y.length; c++) d[r][c] = Math.min(d[r - 1][c] + 1, d[r][c - 1] + 1, d[r - 1][c - 1] + (x[r - 1] === y[c - 1] ? 0 : 1)); return d[x.length][y.length]; };
      if (!users.length) users = all.filter((u) => words.every((w) => w.length >= 5 && nm(u.name || "").split(/\s+/).some((t) => lev(t, w) <= (w.length >= 8 ? 2 : 1)))).slice(0, 6);
    }
    const mine = [];
    for (const u of users) if (u.titles.length && (a.isAdmin || (await sellerOfUser(u.id)) === a.sellerId)) mine.push(u);
    if (!mine.length) return fail(a.isAdmin ? "Não achei sócio com título com esse nome/telefone." : "Não achei esse cliente entre os seus (vinculados a você) com título. Confira o nome ou use o telefone.");
    if (mine.length > 5) return fail(`Achei ${mine.length} pessoas: ${mine.map((u) => u.name).join(", ")}. Peça o nome completo ou o telefone.`);
    const now = Date.now(), day = 86400000;
    const rows = mine.map((u) => ({
      cliente: u.name, ...(a.isAdmin && u.phone ? { telefone: u.phone } : {}),
      titulos: u.titles.map((t) => {
        const open = t.payments.filter((p) => p.status === "PENDING" || p.status === "OVERDUE");
        const late = open.filter((p) => p.status === "OVERDUE" || p.dueDate.getTime() < now - day);
        const entry = t.payments.find((p) => p.kind === "ENTRY");
        const next = open.filter((p) => !late.includes(p)).sort((x, y) => x.dueDate.getTime() - y.dueDate.getTime())[0];
        const paid = t.payments.filter((p) => p.status === "RECEIVED");
        const oldest = late.length ? Math.max(...late.map((p) => Math.floor((now - p.dueDate.getTime()) / day))) : 0;
        const resumo = entry && entry.status !== "RECEIVED" ? (late.length ? "COM PENDÊNCIA: entrada não paga e vencida" : "AGUARDANDO A ENTRADA") : late.length ? "COM PENDÊNCIA" : "EM DIA";
        return {
          titulo: t.number, resumo, statusDoTitulo: titleStatus[t.status] ?? t.status,
          entrada: entry ? (payStatus[entry.status] ?? entry.status) : "—",
          parcelasPagas: `${paid.filter((p) => p.kind === "INSTALLMENT").length} de ${t.installments}`, valorPago: brl(paid.reduce((n, p) => n + p.valueCents, 0)),
          vencidas: late.length ? { quantidade: late.length, valor: brl(late.reduce((n, p) => n + p.valueCents, 0)), maiorAtrasoDias: oldest } : null,
          proxima: next ? { vencimento: fmtBrt(next.dueDate), valor: brl(next.valueCents) } : null,
        };
      }),
    }));
    return ok("Situação dos clientes. Diga primeiro se está EM DIA ou COM PENDÊNCIA, depois os detalhes curtos. Se houver pendência, ofereça gerar/enviar o link da cobrança (cliente_faturas).", rows);
  }
  if (name === "cliente_faturas" || name === "cliente_gerar_fatura") {
    const u = await scopedClient(a, String(i.telefone || ""));
    if (!u) return fail("Não achei esse cliente entre os seus (vinculados a você).");
    if (name === "cliente_faturas") return myInvoices(u.id, !!i.incluir_pagas);
    return invoiceFor({ userId: u.id, channel: ctx.channel }, { paymentId: String(i.fatura_id || ""), billing: BILL[String(i.pagamento) as "PIX"] ?? "PIX" });
  }
  return fail("Ferramenta desconhecida.");
}
