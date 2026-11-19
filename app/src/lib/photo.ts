import { db } from "./db";
import { createHmac, timingSafeEqual } from "crypto";
import sharp from "sharp";
import { getConfig } from "./config";
import type { SessionUser } from "./session";

export const PHOTO_MAX_BYTES = 400 * 1024;
export type PhotoKind = "USER" | "DEPENDENT";
export const isKind = (k: string): k is PhotoKind => k === "USER" || k === "DEPENDENT";

const STAFF = ["ADMIN", "STAFF"];

/** Quem pode trocar a foto: a própria pessoa (titular), o titular do dependente, ou a equipe. */
export async function canEditPhoto(u: SessionUser, kind: PhotoKind, id: string) {
  if (STAFF.includes(u.role)) return true;
  if (kind === "USER") return u.id === id;
  const d = await db.dependent.findUnique({ where: { id }, select: { title: { select: { holderId: true } } } });
  return d?.title.holderId === u.id;
}
/** Quem pode ver: quem pode editar + a portaria. */
export async function canViewPhoto(u: SessionUser, kind: PhotoKind, id: string) {
  return u.role === "GATE" || canEditPhoto(u, kind, id);
}

/** Confere se os bytes são mesmo uma imagem (JPEG, PNG ou WebP), sem confiar no tipo informado. */
export function sniffImage(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

/** Quais ids têm foto (sem trazer os bytes). */
export async function photoSet(kind: PhotoKind, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await db.photo.findMany({ where: { ownerKind: kind, ownerId: { in: ids } }, select: { ownerId: true, updatedAt: true } });
  return new Map(rows.map((r) => [r.ownerId, r.updatedAt.getTime()]));
}

// ── Temporada: a foto pode ser trocada UMA vez por vigência do título (a primeira foto não conta como troca) ──
async function titleFor(kind: PhotoKind, id: string) {
  if (kind === "USER") return db.title.findFirst({ where: { holderId: id, status: { not: "CANCELLED" } }, orderBy: { number: "desc" }, select: { validUntil: true } });
  return (await db.dependent.findUnique({ where: { id }, select: { title: { select: { validUntil: true } } } }))?.title ?? null;
}
const seasonOf = (t: { validUntil: Date | null } | null) => (t?.validUntil ? t.validUntil.toISOString().slice(0, 10) : "pre");

/** Estado da foto: existe? pode trocar agora? quando libera? */
export async function photoRule(kind: PhotoKind, id: string) {
  const t = await titleFor(kind, id);
  const season = seasonOf(t);
  const p = await db.photo.findUnique({ where: { ownerKind_ownerId: { ownerKind: kind, ownerId: id } }, select: { seasonKey: true, changes: true } });
  const locked = !!p && p.seasonKey === season && p.changes >= 1;
  return { season, exists: !!p, locked, nextAt: locked ? t?.validUntil ?? null : null, prev: p };
}

export const LOCK_MSG = (nextAt: Date | null) => `A foto só pode ser trocada uma vez por temporada${nextAt ? `. Nova troca liberada após a renovação (${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(nextAt)})` : ""}. Se foi enviada errada, peça ao parque para corrigir.`;

export const PHOTO_SIDE = 360;

/**
 * Reprocessa a foto recebida: corrige a rotação, recorta em quadrado, reduz para 360 px, comprime (JPEG) e
 * REMOVE os dados ocultos da câmera (EXIF/GPS). O arquivo recebido não é guardado: só o resultado vai para o banco.
 */
export async function normalizePhoto(input: Buffer): Promise<Buffer> {
  return sharp(input, { failOn: "error", limitInputPixels: 40_000_000 })
    .rotate()
    .resize(PHOTO_SIDE, PHOTO_SIDE, { fit: "cover", position: "centre" })
    .jpeg({ quality: 74, mozjpeg: true })
    .toBuffer();
}

/** Grava a foto respeitando o limite (a equipe ignora o limite). Guarda só a versão reduzida. */
export async function savePhoto(kind: PhotoKind, id: string, _mime: string, original: Buffer, staff: boolean) {
  const rule = await photoRule(kind, id);
  if (rule.locked && !staff) return { ok: false as const, error: LOCK_MSG(rule.nextAt) };
  let data: Buffer;
  try { data = await normalizePhoto(original); } catch { return { ok: false as const, error: "Não foi possível processar essa foto. Tente outra." }; }
  const mime = "image/jpeg";
  const changes = !rule.exists ? 0 : rule.prev!.seasonKey === rule.season ? rule.prev!.changes + 1 : 1;
  const bytes = Uint8Array.from(data);
  await db.photo.upsert({
    where: { ownerKind_ownerId: { ownerKind: kind, ownerId: id } },
    update: { mime, data: bytes, seasonKey: rule.season, changes: staff ? (rule.prev && rule.prev.seasonKey === rule.season ? rule.prev.changes : 0) : changes },
    create: { ownerKind: kind, ownerId: id, mime, data: bytes, seasonKey: rule.season, changes: 0 },
  });
  return { ok: true as const };
}

// ── Link pessoal da carteirinha/foto (sem login): "D" = dependente, "U" = titular. Vale durante a temporada do título e
//    some se for invalidado (nova versão), se a pessoa for removida ou se o título for cancelado. ──
const secret = () => process.env.SESSION_SECRET || "dev-secret-change-me-dev-secret-change-me";
const sig = (p: string) => createHmac("sha256", secret()).update("foto:" + p).digest("base64url").slice(0, 22);
export function makePhotoLink(id: string, ver = 0, kind: "D" | "U" = "D") {
  const p = kind === "D" ? `P:${id}:${ver}` : `P:U:${id}:${ver}`; // formato "D" mantém os links já enviados
  return `${Buffer.from(p).toString("base64url")}.${sig(p)}`;
}
function parsePhotoLink(token: string): { kind: "D" | "U"; id: string; ver: number } | null {
  const [a, s] = (token || "").split(".");
  if (!a || !s) return null;
  let p = ""; try { p = Buffer.from(a, "base64url").toString("utf8"); } catch { return null; }
  const want = sig(p);
  if (want.length !== s.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  const u = /^P:U:([\w-]+):(\d{1,6})$/.exec(p); if (u) return { kind: "U", id: u[1], ver: Number(u[2]) };
  const d = /^P:([\w-]+):(\d{1,6})$/.exec(p);
  return d ? { kind: "D", id: d[1], ver: Number(d[2]) } : null;
}
/** Confere assinatura, versão e situação do título. Devolve a pessoa e até quando o link vale (fim da vigência). */
export async function resolvePhotoLink(token: string) {
  const p = parsePhotoLink(token);
  if (!p) return null;
  if (p.kind === "D") {
    const dep = await db.dependent.findUnique({ where: { id: p.id }, select: { id: true, name: true, photoLinkVer: true, titleId: true, title: { select: { status: true, validUntil: true } } } });
    if (!dep || dep.photoLinkVer !== p.ver || dep.title.status === "CANCELLED") return null;
    return { kind: "DEPENDENT" as const, depId: dep.id, id: dep.id, name: dep.name, titleId: dep.titleId, validUntil: dep.title.validUntil };
  }
  const u = await db.user.findUnique({ where: { id: p.id }, select: { id: true, name: true, photoLinkVer: true } });
  if (!u || u.photoLinkVer !== p.ver) return null;
  const t = await db.title.findFirst({ where: { holderId: u.id, status: { not: "CANCELLED" } }, orderBy: { number: "desc" }, select: { id: true, validUntil: true } });
  if (!t) return null;
  return { kind: "USER" as const, depId: u.id, id: u.id, name: u.name || "Titular", titleId: t.id, validUntil: t.validUntil };
}

/** URL do link pessoal (carteirinha + foto). `rotate` invalida o anterior. */
export async function personalLink(kind: "D" | "U", id: string, rotate = false) {
  const base = ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
  let ver = 0;
  if (kind === "D") ver = rotate ? (await db.dependent.update({ where: { id }, data: { photoLinkVer: { increment: 1 } }, select: { photoLinkVer: true } })).photoLinkVer : (await db.dependent.findUnique({ where: { id }, select: { photoLinkVer: true } }))?.photoLinkVer ?? 0;
  else ver = rotate ? (await db.user.update({ where: { id }, data: { photoLinkVer: { increment: 1 } }, select: { photoLinkVer: true } })).photoLinkVer : (await db.user.findUnique({ where: { id }, select: { photoLinkVer: true } }))?.photoLinkVer ?? 0;
  return `${base}/foto/${makePhotoLink(id, ver, kind)}`;
}
