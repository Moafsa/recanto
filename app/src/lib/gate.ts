// Acesso de portaria: funcionário com papel GATE (só enxerga a portaria) que entra por um link pessoal.
import { createHash, randomBytes } from "crypto";
import QRCode from "qrcode";
import { db } from "./db";
import { getConfig } from "./config";

export const GATE_LINK_DAYS = 90;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function linkUrl(token: string) {
  return `${((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "")}/acesso/${token}`;
}

/** Gera um link novo e revoga os anteriores desse funcionário. O token só existe aqui: no banco fica o hash. */
export async function issueLink(userId: string, byId: string) {
  await db.accessLink.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  const token = randomBytes(32).toString("base64url");
  await db.accessLink.create({ data: { userId, tokenHash: sha(token), expiresAt: new Date(Date.now() + GATE_LINK_DAYS * 86400000), createdById: byId } });
  const url = await linkUrl(token);
  return { url, qr: await QRCode.toString(url, { type: "svg", margin: 1, width: 220, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }), expiresAt: new Date(Date.now() + GATE_LINK_DAYS * 86400000) };
}

export async function createGateUser(name: string, byId: string) {
  const user = await db.user.create({ data: { name: name.trim(), role: "GATE" } });
  return { user, ...(await issueLink(user.id, byId)) };
}

export async function disableGateUser(userId: string) {
  await db.accessLink.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await db.user.updateMany({ where: { id: userId, role: { in: ["GATE", "DISABLED"] } }, data: { role: "DISABLED" } });
}

/** Troca o token do link por um usuário válido (ou null). */
export async function consumeLink(token: string) {
  const l = await db.accessLink.findUnique({ where: { tokenHash: sha(token) } });
  if (!l || l.revokedAt || l.expiresAt < new Date()) return null;
  const user = await db.user.findUnique({ where: { id: l.userId } });
  if (!user || user.role !== "GATE") return null;
  await db.accessLink.update({ where: { id: l.id }, data: { lastUsedAt: new Date() } });
  return user;
}

export async function listGate() {
  const gate = await db.user.findMany({ where: { role: { in: ["GATE", "DISABLED"] } }, orderBy: { createdAt: "desc" } });
  const links = await db.accessLink.findMany({ where: { userId: { in: gate.map((u) => u.id) } }, orderBy: { createdAt: "desc" } });
  return gate.map((u) => {
    const mine = links.filter((l) => l.userId === u.id), live = mine.find((l) => !l.revokedAt && l.expiresAt > new Date());
    return { id: u.id, name: u.name || "Sem nome", active: u.role === "GATE", hasLink: !!live, expiresAt: live?.expiresAt ?? null, lastUsedAt: mine.map((l) => l.lastUsedAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null };
  });
}
