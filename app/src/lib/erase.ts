// Exclusão de um titular. Sem pagamentos recebidos: apaga tudo. Com pagamentos recebidos: ANONIMIZA (apaga os dados
// pessoais e mantém só os valores/datas das cobranças, que a contabilidade precisa guardar). Cobranças em aberto são
// canceladas no Asaas antes, para ninguém pagar uma fatura de uma conta apagada.
import { db } from "./db";
import { asaas } from "./asaas";
import { phoneVariants } from "./phone";
import { audit } from "./notices";

export async function previewErase(holderId: string) {
  const u = await db.user.findUnique({ where: { id: holderId }, include: { titles: { include: { dependents: { select: { id: true } }, payments: true } } } });
  if (!u) return null;
  const pays = u.titles.flatMap((t) => t.payments);
  const received = pays.filter((p) => p.status === "RECEIVED");
  const open = pays.filter((p) => p.status === "PENDING" || p.status === "OVERDUE");
  const entries = await db.entry.count({ where: { titleId: { in: u.titles.map((t) => t.id) } } });
  return {
    role: u.role, name: u.name, codes: u.titles.map((t) => t.code ?? String(t.number).padStart(3, "0")),
    dependents: u.titles.reduce((s, t) => s + t.dependents.length, 0), entries,
    received: { count: received.length, cents: received.reduce((s, p) => s + p.valueCents + p.feeCents, 0) },
    open: { count: open.length, inAsaas: open.filter((p) => p.asaasId).length },
    mode: received.length > 0 ? ("ANONYMIZE" as const) : ("DELETE" as const),
  };
}

export async function eraseHolder(holderId: string, staffId: string) {
  const u = await db.user.findUnique({ where: { id: holderId }, include: { titles: { include: { dependents: true, payments: true } } } });
  if (!u) return { ok: false as const, error: "Titular não encontrado" };
  if (u.role !== "MEMBER") return { ok: false as const, error: "Só é possível excluir sócios (não equipe nem administradores)." };
  const titleIds = u.titles.map((t) => t.id), depIds = u.titles.flatMap((t) => t.dependents.map((d) => d.id));
  const anonymize = u.titles.some((t) => t.payments.some((p) => p.status === "RECEIVED"));
  const codes = u.titles.map((t) => t.code ?? t.number).join(", ");

  // 1) cancela as cobranças em aberto no Asaas (se falhar, nada é apagado)
  for (const p of u.titles.flatMap((t) => t.payments).filter((p) => (p.status === "PENDING" || p.status === "OVERDUE") && p.asaasId)) {
    try { await asaas(`/payments/${p.asaasId}`, { method: "DELETE" }); }
    catch (e) { if (!/404|n[aã]o encontrad|not found|inexistente/i.test((e as Error).message)) return { ok: false as const, error: `Não foi possível cancelar uma cobrança no Asaas (${(e as Error).message.slice(0, 120)}). Nada foi apagado.` }; }
  }

  const phones = [u.phone, ...u.titles.flatMap((t) => t.dependents.map((d) => d.phone))].filter(Boolean).flatMap((p) => phoneVariants(p!));
  const emails = u.email ? [u.email] : [];
  await db.$transaction(async (tx) => {
    await tx.photo.deleteMany({ where: { OR: [{ ownerKind: "USER", ownerId: u.id }, { ownerKind: "DEPENDENT", ownerId: { in: depIds } }] } });
    await tx.chatSession.deleteMany({ where: { OR: [{ userId: u.id }, ...(phones.length ? [{ externalId: { in: phones } }] : [])] } });
    await tx.lead.deleteMany({ where: { OR: [...(phones.length ? [{ phone: { in: phones } }] : []), ...(emails.length ? [{ email: { in: emails } }] : [])] } });
    if (!anonymize) {
      await tx.entry.deleteMany({ where: { titleId: { in: titleIds } } });
      await tx.title.deleteMany({ where: { holderId: u.id } });
      await tx.user.delete({ where: { id: u.id } });
    } else {
      await tx.entry.updateMany({ where: { titleId: { in: titleIds } }, data: { personName: "Pessoa removida", reason: null } });
      await tx.dependent.deleteMany({ where: { titleId: { in: titleIds } } });
      await tx.contractAcceptance.updateMany({ where: { titleId: { in: titleIds } }, data: { bodySnapshot: "[texto removido na anonimização do titular]", ip: null, userAgent: null, signerName: null, signerCpf: null, signerContact: null } });
      await tx.payment.updateMany({ where: { titleId: { in: titleIds }, status: { in: ["PENDING", "OVERDUE"] } }, data: { status: "CANCELLED" } });
      await tx.title.updateMany({ where: { holderId: u.id }, data: { status: "CANCELLED", notes: `Titular anonimizado em ${new Date().toISOString().slice(0, 10)} (dados pessoais apagados; valores das cobranças mantidos).` } });
      await tx.user.update({ where: { id: u.id }, data: { name: "Titular removido", email: null, phone: null, cpf: null, birthDate: null, cep: null, street: null, streetNumber: null, complement: null, district: null, city: null, state: null, photoLinkVer: { increment: 1 } } });
    }
  });
  await audit({ actorId: staffId, channel: "ADMIN", action: anonymize ? "TITULAR_ANONIMIZADO" : "TITULAR_EXCLUIDO", detail: `Título(s) ${codes}` });
  return { ok: true as const, mode: anonymize ? ("ANONYMIZE" as const) : ("DELETE" as const) };
}
