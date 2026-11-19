// Fila de respostas do WhatsApp: o cliente costuma mandar várias mensagens seguidas ("oi" / "quanto custa" / "?").
// Em vez de responder uma por uma, esperamos um curto silêncio e respondemos tudo de uma vez, como uma só.
import { db } from "./db";
import { getConfig } from "./config";
import { answerSession } from "./ai";
import { sendText } from "./conextbot";

type Slot = { timer?: NodeJS.Timeout; firstAt: number; running: boolean; phone: string };
const slots = new Map<string, Slot>();
const MAX_WAIT_MS = 30_000; // mesmo que o cliente continue digitando, responde no máximo após 30 s do primeiro

async function delayMs() {
  const s = Number(await getConfig("WA_REPLY_DELAY")) || 7;
  return Math.min(Math.max(s, 1), 20) * 1000;
}

/** Chame a cada mensagem gravada: (re)agenda a resposta daquele cliente. */
export async function scheduleReply(sessionId: string, phone: string) {
  const wait = await delayMs();
  const slot = slots.get(sessionId) ?? { firstAt: Date.now(), running: false, phone };
  slots.set(sessionId, slot);
  if (slot.timer) clearTimeout(slot.timer);
  if (slot.running) return; // quando terminar a geração atual, ele reavalia (descarta resposta velha se chegou mensagem)
  const remaining = Math.max(0, MAX_WAIT_MS - (Date.now() - slot.firstAt));
  slot.timer = setTimeout(() => void run(sessionId), Math.min(wait, remaining));
}

async function run(sessionId: string) {
  const slot = slots.get(sessionId);
  if (!slot || slot.running) return;
  slot.running = true;
  try {
    const r = await answerSession(sessionId, slot.phone);
    if (r.reply) await sendText(slot.phone, r.reply);
    else if (r.stale) { slot.running = false; slot.firstAt = Date.now(); slot.timer = setTimeout(() => void run(sessionId), 1500); return; }
  } catch (e) {
    console.error("[wa-queue]", e);
  }
  slots.delete(sessionId);
}

/** Depois de um deploy: responde quem ficou sem resposta nos últimos 5 minutos. */
export async function resumePending() {
  const since = new Date(Date.now() - 5 * 60_000);
  const sessions = await db.chatSession.findMany({ where: { channel: "WHATSAPP", humanTakeover: false, updatedAt: { gt: since } }, select: { id: true, externalId: true } });
  for (const s of sessions) {
    const last = await db.chatMessage.findFirst({ where: { sessionId: s.id }, orderBy: { createdAt: "desc" } });
    if (last?.role === "user" && s.externalId) await scheduleReply(s.id, s.externalId);
  }
}
