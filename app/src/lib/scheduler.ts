// Agendador interno (1 réplica): dispara o resumo diário depois do horário configurado, uma vez por dia.
import { db } from "./db";
import { getConfig } from "./config";
import { brtDate, brtHour } from "./time";
import { sendDailyReport } from "./report";
import { resumePending } from "./wa-queue";
import { runRenewalJob } from "./renewal";
import { runFollowUps } from "./followup";
import { dailyPayoutJob, syncPayouts } from "./sellers";
import { diskAlertJob } from "./disk";
import { syncPlatformFees } from "./platform";
import { runPixAuto } from "./pix-auto";
import { runInstallmentNotices } from "./installment-notices";

const KEY = "report:state"; // { date, tries, at }
let started = false;

/** Uma vez por dia (a partir das 9h, Brasília): vence títulos e avisa renovações. */
async function dailyRenewal() {
  if (brtHour(new Date()) < 9) return;
  const today = brtDate(new Date());
  const row = await db.setting.findUnique({ where: { key: "renewal:last" } });
  if (row?.value === today) return;
  await db.setting.upsert({ where: { key: "renewal:last" }, update: { value: today }, create: { key: "renewal:last", value: today } });
  console.log("[renovacao]", today, JSON.stringify(await runRenewalJob()));
}

async function tick() {
  // fotos recebidas no WhatsApp ficam guardadas só por 2 horas
  await db.chatSession.updateMany({ where: { lastMediaData: { not: null }, lastMediaAt: { lt: new Date(Date.now() - 2 * 3600_000) } }, data: { lastMediaData: null, lastMediaId: null } }).catch(() => {});
  await runFollowUps().then((r) => { if (r.sent || r.tasks) console.log("[followup]", JSON.stringify(r)); }).catch((e) => console.error("[followup]", e));
  await dailyRenewal().catch((e) => console.error("[renovacao]", e));
  if (new Date().getMinutes() % 5 === 0) await syncPlatformFees().catch((e) => console.error("[plataforma]", e));
  await dailyPayoutJob().catch((e) => console.error("[repasse-vendedores]", e));
  if (new Date().getMinutes() % 30 === 0) await runInstallmentNotices().then((r) => { if (r.sent || r.errors.length) console.log("[avisos-parcela]", JSON.stringify(r)); }).catch((e) => console.error("[avisos-parcela]", e));
  if (new Date().getMinutes() % 10 === 0) await runPixAuto().catch((e) => console.error("[pix-auto]", e));
  if (new Date().getMinutes() % 15 === 0) await diskAlertJob().catch((e) => console.error("[disco]", e));
  if (new Date().getMinutes() % 5 === 0) { await syncPayouts().catch((e) => console.error("[repasse-sync]", e)); await (await import("./manual-pix")).syncManualPix().catch((e) => console.error("[pix-avulso-sync]", e)); }
  if ((await getConfig("REPORT_ENABLED")) === "false") return;
  const hour = Number(await getConfig("REPORT_HOUR")) || 19;
  const now = new Date();
  if (brtHour(now) < hour) return;
  const today = brtDate(now);
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const st = row ? (JSON.parse(row.value) as { date: string; tries: number; at: number; done?: boolean }) : null;
  if (st?.date === today && (st.done || st.tries >= 3 || now.getTime() - st.at < 10 * 60000)) return;
  const tries = st?.date === today ? st.tries + 1 : 1;
  await db.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify({ date: today, tries, at: now.getTime() }) }, create: { key: KEY, value: JSON.stringify({ date: today, tries, at: now.getTime() }) } });
  const r = await sendDailyReport({ date: today });
  console.log("[relatorio]", today, JSON.stringify(r));
  if (r.emails + r.whatsapps > 0 || (!r.errors.length))
    await db.setting.update({ where: { key: KEY }, data: { value: JSON.stringify({ date: today, tries, at: now.getTime(), done: true }) } });
}

export function startScheduler() {
  if (started) return;
  started = true;
  const run = () => tick().catch((e) => console.error("[scheduler]", e));
  setTimeout(() => void resumePending().catch((e) => console.error("[resume]", e)), 25000);
  setTimeout(run, 20000);
  setInterval(run, 60000);
}
