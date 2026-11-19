// Escopo do vendedor logado no admin: ele só enxerga e mexe no que é dele (leads, conversas e tarefas dos clientes vinculados).
// ADMIN/STAFF: sem filtro. Qualquer outro papel nunca chega aqui (as rotas listam os papéis aceitos).
import type { SessionUser } from "./session";

const sid = (u: Pick<SessionUser, "sellerId">) => u.sellerId ?? "§sem-vendedor§";
export const isSeller = (u: Pick<SessionUser, "role">) => u.role === "SELLER";

export const leadWhere = (u: SessionUser) => (isSeller(u) ? { sellerId: sid(u) } : {});
/** Conversas do cliente dele: pelo lead ou pelo cadastro vinculado. As conversas do próprio vendedor com a Pérola ficam de fora. */
export const chatWhere = (u: SessionUser) => (isSeller(u) ? { OR: [{ lead: { is: { sellerId: sid(u) } } }, { user: { is: { sellerId: sid(u) } } }] } : {});
export const taskWhere = (u: SessionUser) => (isSeller(u) ? { OR: [{ lead: { is: { sellerId: sid(u) } } }, { assigneeId: u.id }, { createdById: u.id }] } : {});
