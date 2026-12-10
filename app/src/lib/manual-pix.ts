// PIX avulso: o administrador informa a chave e o valor e o sistema envia pela API do Asaas (/transfers).
// Segurança: só ADMIN (a rota confere), limite por envio e por dia, registro ANTES de chamar o Asaas, trava contra duplicidade
// e o webhook de validação de saque só aprova o que está registrado aqui (conferindo valor e chave).
import { db } from "./db";
import { asaas } from "./asaas";
import { getConfig } from "./config";
import { brl } from "./park";
import { audit } from "./notices";
import { brtDate } from "./time";
import { PIX_TYPES } from "./sellers";

export const MANUAL_PIX_MAX_CENTS = 100000; // R$ 1.000,00 por envio
export const MANUAL_PIX_DAY_MAX_CENTS = 300000; // R$ 3.000,00 por dia
export type PixType = (typeof PIX_TYPES)[number];

const digits = (s: string) => s.replace(/\D/g, "");
/** Normaliza a chave conforme o tipo; devolve null se o formato não confere. */
export function normalizePixKey(raw: string, type: string): string | null {
  const s = raw.trim();
  if (type === "EMAIL") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 77 ? s.toLowerCase() : null;
  if (type === "CPF") return digits(s).length === 11 ? digits(s) : null;
  if (type === "CNPJ") return digits(s).length === 14 ? digits(s) : null;
  if (type === "PHONE") { let d = digits(s); if (d.startsWith("55") && d.length >= 12) d = d.slice(2); return d.length === 10 || d.length === 11 ? "+55" + d : null; }
  if (type === "EVP") return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s.toLowerCase() : null;
  return null;
}
export function guessPixType(raw: string): PixType {
  const s = raw.trim();
  if (s.includes("@")) return "EMAIL";
  if (/^[0-9a-f]{8}-/i.test(s)) return "EVP";
  const d = digits(s);
  if (d.length === 14) return "CNPJ";
  if (s.startsWith("+") || d.length === 10 || d.startsWith("55")) return "PHONE";
  return "CPF";
}
const mask = (k: string) => (k.includes("@") ? k.replace(/^(.{2}).*(@.*)$/, "$1***$2") : k.length > 6 ? k.slice(0, 3) + "…" + k.slice(-3) : "***");

export async function sendManualPix(i: { amountCents: number; pixKey: string; pixKeyType: string; note?: string }, who: { userId: string; name: string }): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(i.amountCents) || i.amountCents < 100) return { ok: false, message: "Valor mínimo: R$ 1,00" };
  if (i.amountCents > MANUAL_PIX_MAX_CENTS) return { ok: false, message: `Limite por envio: ${brl(MANUAL_PIX_MAX_CENTS)}. Para valores maiores, faça direto no painel do Asaas.` };
  const key = normalizePixKey(i.pixKey, i.pixKeyType);
  if (!key) return { ok: false, message: "A chave PIX não confere com o tipo escolhido" };
  if (!(await getConfig("ASAAS_API_KEY"))) return { ok: false, message: "Chave do Asaas não configurada (Admin → Integrações)" };
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const recent = await db.manualPix.findMany({ where: { createdAt: { gt: since }, status: { in: ["PROCESSING", "AWAITING", "SENT", "UNKNOWN"] } } });
  if (recent.some((r) => r.pixKey === key && r.amountCents === i.amountCents && Date.now() - r.createdAt.getTime() < 10 * 60 * 1000)) return { ok: false, message: "Um PIX igual (mesma chave e valor) foi criado há menos de 10 minutos. Confira a lista abaixo antes de repetir." };
  const today = brtDate(new Date());
  const dayTotal = recent.filter((r) => brtDate(r.createdAt) === today).reduce((a, r) => a + r.amountCents, 0);
  if (dayTotal + i.amountCents > MANUAL_PIX_DAY_MAX_CENTS) return { ok: false, message: `Limite diário de PIX avulso: ${brl(MANUAL_PIX_DAY_MAX_CENTS)} (já enviado hoje: ${brl(dayTotal)})` };

  const note = (i.note ?? "").trim().slice(0, 100) || null;
  const rec = await db.manualPix.create({ data: { amountCents: i.amountCents, pixKey: key, pixKeyType: i.pixKeyType, note, byUserId: who.userId, byName: who.name } });
  await audit({ actorId: who.userId, channel: "ADMIN", action: "PIX_AVULSO_PEDIDO", detail: `${brl(i.amountCents)} para ${i.pixKeyType} ${mask(key)} (registro ${rec.id.slice(-6)})` });
  try {
    const r = await asaas<{ id?: string; status?: string }>("/transfers", {
      method: "POST",
      body: JSON.stringify({ value: i.amountCents / 100, pixAddressKey: key, pixAddressKeyType: i.pixKeyType, operationType: "PIX", description: (note || "PIX Recanto da Lagoa").slice(0, 100), externalReference: rec.id }),
    });
    await db.manualPix.update({ where: { id: rec.id }, data: { status: "AWAITING", asaasId: r.id ?? null } });
    const fin = r.status ? await settleManualPix(rec.id, r.status) : "AWAITING";
    return { ok: fin !== "FAILED", message: fin === "SENT" ? `PIX de ${brl(i.amountCents)} pago.` : fin === "FAILED" ? `O Asaas não concluiu o PIX (${r.status}).` : `PIX de ${brl(i.amountCents)} criado no Asaas, AINDA NÃO PAGO. Se o Asaas pedir autorização, confirme lá.` };
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 500);
    if (/^Asaas 4\d\d/.test(msg)) { await db.manualPix.update({ where: { id: rec.id }, data: { status: "FAILED", error: msg } }); return { ok: false, message: `O Asaas recusou o PIX: ${msg}` }; }
    await db.manualPix.update({ where: { id: rec.id }, data: { status: "UNKNOWN", error: msg } });
    return { ok: false, message: `Sem resposta do Asaas. Confira lá antes de reenviar (registro ${rec.id.slice(-6)}).` };
  }
}

export async function settleManualPix(id: string, asaasStatus: string, reason?: string | null): Promise<"SENT" | "FAILED" | "AWAITING"> {
  if (asaasStatus === "DONE") { await db.manualPix.update({ where: { id }, data: { status: "SENT", error: null } }); await audit({ channel: "ADMIN", action: "PIX_AVULSO_PAGO", detail: id.slice(-6) }); return "SENT"; }
  if (asaasStatus === "FAILED" || asaasStatus === "CANCELLED") { await db.manualPix.update({ where: { id }, data: { status: "FAILED", error: reason ? `Asaas: ${reason.slice(0, 300)}` : "O Asaas não concluiu a transferência" } }); return "FAILED"; }
  return "AWAITING";
}

export async function syncManualPix() {
  const open = await db.manualPix.findMany({ where: { status: "AWAITING", asaasId: { not: null } }, take: 20 });
  for (const p of open) {
    const t = await asaas<{ status?: string; failReason?: string | null }>(`/transfers/${p.asaasId}`).catch(() => null);
    if (t?.status) await settleManualPix(p.id, t.status, t.failReason ?? null);
  }
}

/** Resolve um PIX "sem resposta" depois de conferir no Asaas. */
export async function resolveManualPix(id: string, sent: boolean) {
  const p = await db.manualPix.findUnique({ where: { id } });
  if (!p || p.status !== "UNKNOWN") return false;
  await db.manualPix.update({ where: { id }, data: sent ? { status: "SENT" } : { status: "FAILED", error: "Marcado como não enviado" } });
  return true;
}
