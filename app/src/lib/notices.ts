import { db } from "./db";

const vigente = (now: Date) => ({
  active: true,
  AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
});

/** Avisos valendo agora (entram no prompt da Pérola). */
export const activeNotices = (now = new Date()) => db.notice.findMany({ where: vigente(now), orderBy: { createdAt: "asc" } });

/** Vigentes + agendados para o futuro (não expirados nem encerrados). */
export const pendingNotices = (now = new Date()) =>
  db.notice.findMany({ where: { active: true, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }] });

export const createNotice = (d: { kind: string; text: string; startsAt?: Date | null; endsAt?: Date | null; createdBy?: string | null; channel?: string | null }) =>
  db.notice.create({ data: { kind: d.kind, text: d.text.trim(), startsAt: d.startsAt ?? null, endsAt: d.endsAt ?? null, createdBy: d.createdBy ?? null, channel: d.channel ?? null } });

export const endNotice = (id: string) => db.notice.updateMany({ where: { id, active: true }, data: { active: false } });

export const audit = (a: { actorId?: string | null; channel: string; action: string; detail: string }) =>
  db.auditLog.create({ data: { actorId: a.actorId ?? null, channel: a.channel, action: a.action, detail: a.detail.slice(0, 1000) } }).catch(() => null);
