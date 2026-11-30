// Aviso de disco cheio (o disco do contêiner é o do servidor). Uma vez por dia, quando passa de 85%.
import { statfs } from "fs/promises";
import { db } from "./db";
import { getConfig } from "./config";
import { sendMail, smtpConfigured } from "./mail";
import { conextbotConfigured, sendText } from "./conextbot";
import { normalizePhone } from "./phone";
import { brtDate } from "./time";

export const DISK_LIMIT = 85;
export async function diskUsedPercent(path = "/") {
  const s = await statfs(path);
  const used = s.blocks - s.bfree;
  return Math.ceil((used / (used + s.bavail)) * 100); // mesma conta do df
}

export async function diskAlertJob() {
  const pct = await diskUsedPercent();
  if (pct < DISK_LIMIT) return;
  const today = brtDate(new Date()), key = "disk:alert:last";
  if ((await db.setting.findUnique({ where: { key } }))?.value === today) return;
  const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
  const text = `⚠️ Servidor do Recanto: disco ${pct}% cheio. Se chegar a 100% o banco de dados para. Libere espaço no servidor.`;
  let sent = 0;
  if (await smtpConfigured()) for (const to of list(await getConfig("REPORT_EMAILS"))) await sendMail(to, `Disco do servidor ${pct}% cheio`, `<p>${text}</p>`).then(() => sent++).catch((e) => console.error("[disco] e-mail", (e as Error).message));
  if (await conextbotConfigured()) for (const raw of list(await getConfig("REPORT_WHATSAPP"))) { const to = normalizePhone(raw); if (to) await sendText(to, text).then(() => sent++).catch((e) => console.error("[disco] whatsapp", (e as Error).message)); }
  console.warn(`[disco] ${pct}% usado; avisos enviados: ${sent}`);
  if (sent) await db.setting.upsert({ where: { key }, update: { value: today }, create: { key, value: today } });
}
