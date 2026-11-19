// Vigência e renovação anual do título: estado para telas, avisos por e-mail e vencimento automático.
import { db } from "./db";
import { PARK, brl } from "./park";
import { renderEmail, sendMail, smtpConfigured } from "./mail";
import { getConfig } from "./config";
import { renewalPriceCents } from "./asaas";
import { audit } from "./notices";
import { fmtBrt, brtDate } from "./time";

const DAY = 86400000;

export type Validity = { until: Date | null; daysLeft: number | null; state: "none" | "ok" | "soon" | "expired" };
export function validity(t: { validUntil: Date | null }, now = new Date()): Validity {
  if (!t.validUntil) return { until: null, daysLeft: null, state: "none" };
  const daysLeft = Math.ceil((t.validUntil.getTime() - now.getTime()) / DAY);
  return { until: t.validUntil, daysLeft, state: daysLeft < 0 || t.validUntil < now ? "expired" : daysLeft <= 30 ? "soon" : "ok" };
}

/** Marca como vencidos os títulos cuja vigência acabou e avisa os sócios por e-mail (30, 7 e 1 dia antes, e no vencimento). */
export async function runRenewalJob() {
  const now = new Date();
  const out = { expired: 0, notices: 0 };
  const expiring = await db.title.findMany({ where: { status: { in: ["ACTIVE", "OVERDUE"] }, validUntil: { lt: now } }, include: { holder: true } });
  for (const t of expiring) {
    await db.title.update({ where: { id: t.id }, data: { status: "EXPIRED" } });
    await audit({ channel: "SISTEMA", action: "TITULO_VENCIDO", detail: `Título ${t.code ?? t.number} venceu em ${fmtBrt(t.validUntil!)}` });
    out.expired++;
  }

  const price = await renewalPriceCents();
  const canMail = await smtpConfigured();
  const base = ((await getConfig("APP_URL")) || "https://recantodalagoa.com.br").replace(/\/$/, "");
  const list = await db.title.findMany({ where: { status: { in: ["ACTIVE", "OVERDUE", "EXPIRED"] }, validUntil: { gte: new Date(now.getTime() - 3 * DAY), lte: new Date(now.getTime() + 31 * DAY) } }, include: { holder: true } });
  for (const t of list) {
    const v = validity(t, now);
    if (v.state === "none" || v.daysLeft === null) continue;
    const bucket = v.state === "expired" ? "exp" : v.daysLeft <= 1 ? "1" : v.daysLeft <= 7 ? "7" : "30";
    const key = `${brtDate(t.validUntil!)}:${bucket}`;
    if (t.noticeKey === key || !t.holder.email) continue;
    if (!canMail) break;
    const when = v.state === "expired" ? `venceu em ${fmtBrt(t.validUntil!)}` : v.daysLeft <= 1 ? "vence amanhã ou hoje" : `vence em ${v.daysLeft} dias (${fmtBrt(t.validUntil!)})`;
    try {
      const html = await renderEmail({
        title: v.state === "expired" ? "Seu título venceu" : "Hora de renovar seu título",
        preheader: `O título ${(t.code ?? String(t.number).padStart(3, "0"))} ${when}.`,
        body: `<p>Olá, <b>${(t.holder.name || "sócio").replace(/</g, "")}</b>! O seu título <b>${(t.code ?? String(t.number).padStart(3, "0"))}</b> do ${PARK.name} ${when}.</p><p>${v.state === "expired" ? "Enquanto não renovar, o acesso ao parque fica suspenso para você e seus dependentes." : "Renove com antecedência para manter o acesso seu e da sua família sem interrupção."}${price ? ` A renovação de 12 meses custa <b>${brl(price)}</b> (PIX ou boleto; no cartão é somada a taxa da operadora).` : ""}</p><p>É rápido: entre na Área do sócio, toque em Renovar e escolha a forma de pagamento.</p>`,
        cta: { label: "Renovar meu título", url: `${base}/painel` },
      });
      await sendMail(t.holder.email, v.state === "expired" ? `Seu título ${(t.code ?? String(t.number).padStart(3, "0"))} venceu` : `Renove seu título ${(t.code ?? String(t.number).padStart(3, "0"))}`, html);
      await db.title.update({ where: { id: t.id }, data: { noticeKey: key } });
      out.notices++;
    } catch (e) { console.error("[renewal mail]", e); }
  }
  return out;
}
