// Escopo do vendedor logado no admin. ADMIN/STAFF: sem filtro. Qualquer outro papel nunca chega aqui (as rotas listam os papéis aceitos).
// Leads SEM vendedor e ainda em aberto formam o "pool": todos os vendedores enxergam, até um deles pegar (responder, mudar etapa,
// anotar, criar tarefa, "Pegar cliente") ou o administrador/Pérola delegar. Quem pega primeiro fica com o lead (claimLead).
import type { SessionUser } from "./session";

const sid = (u: Pick<SessionUser, "sellerId">) => u.sellerId ?? "§sem-vendedor§";
export const isSeller = (u: Pick<SessionUser, "role">) => u.role === "SELLER";

export const POOL_STATUS = ["NEW", "CONTACTED", "NEGOTIATING"];
export const poolLead = { sellerId: null, status: { in: POOL_STATUS } };

export const leadWhere = (u: SessionUser) => (isSeller(u) ? { OR: [{ sellerId: sid(u) }, poolLead] } : {});
/** Só os leads dele (sem o pool): para selos/contadores, que não devem inflar com leads de todo mundo. */
export const leadMineWhere = (u: SessionUser) => (isSeller(u) ? { sellerId: sid(u) } : {});

const mineChat = (u: SessionUser) => [{ lead: { is: { sellerId: sid(u) } } }, { user: { is: { sellerId: sid(u) } } }];
/** Conversas do cliente dele (pelo lead ou pelo cadastro vinculado) + as do pool. As conversas do próprio vendedor com a Pérola ficam de fora. */
export const chatWhere = (u: SessionUser) => (isSeller(u) ? { OR: [...mineChat(u), { AND: [{ lead: { is: poolLead } }, { OR: [{ userId: null }, { user: { is: { sellerId: null } } }] }] }] } : {});
export const chatMineWhere = (u: SessionUser) => (isSeller(u) ? { OR: mineChat(u) } : {});

export const taskWhere = (u: SessionUser) => (isSeller(u) ? { OR: [{ lead: { is: { sellerId: sid(u) } } }, { assigneeId: u.id }, { createdById: u.id }] } : {});
/** Para editar/concluir tarefa: as dele + as de lead do pool (mexer nela pega o lead). */
export const taskWriteWhere = (u: SessionUser) => (isSeller(u) ? { OR: [...taskWhere(u).OR!, { lead: { is: poolLead } }] } : {});
