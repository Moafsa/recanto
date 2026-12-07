// Avisos automáticos de parcela do título pelo WhatsApp (templates de utilidade aprovados na Meta).
// Dias em relação ao vencimento: 3 antes, no dia, 2 depois e 7 depois. Cada aviso sai uma única vez por parcela.
import { db } from "./db";
import { getConfig } from "./config";
import { brtDate, brtHour, fmtBrt } from "./time";
import { conextbotConfigured, sendTemplate, templateStatus } from "./conextbot";
import { normalizePhone } from "./phone";

const OFFSETS: Record<number, "avencer" | "atrasada"> = { 3: "avencer", 0: "avencer", [-2]: "atrasada", [-7]: "atrasada" };

export async function runInstallmentNotices(opts: { dry?: boolean } = {}) {
  const out = { sent: 0, planned: [] as string[], skipped: "" , errors: [] as string[] };
  if ((await getConfig("PARCELA_AVISOS")) === "false") { out.skipped = "desligado"; return out; }
  if (!(await conextbotConfigured())) { out.skipped = "ConextBot sem chave"; return out; }
  if (!opts.dry && (brtHour() < 9 || brtHour() >= 19)) { out.skipped = "fora do horário (9h às 19h)"; return out; }
  const names = { avencer: (await getConfig("PARCELA_TEMPLATE_AVENCER")) || "recanto_parcela_a_vencer", atrasada: (await getConfig("PARCELA_TEMPLATE_ATRASADA")) || "recanto_parcela_atrasada" };
  const ok: Record<string, boolean> = {};
  for (const k of ["avencer", "atrasada"] as const) ok[k] = (await templateStatus(names[k])) === "APPROVED";
  if (!ok.avencer && !ok.atrasada) { out.skipped = "templates ainda não aprovados pela Meta"; return out; }

  const today = brtDate();
  const day = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
  const from = new Date(Date.parse(today) - 8 * 86400000), to = new Date(Date.parse(today) + 4 * 86400000);
  const pays = await db.payment.findMany({
    where: { kind: "INSTALLMENT", status: { in: ["PENDING", "OVERDUE"] }, invoiceUrl: { not: null }, billingType: { not: "PIX_AUTOMATICO" }, dueDate: { gte: from, lte: to }, title: { status: { not: "CANCELLED" } } },
    include: { title: { include: { holder: { select: { name: true, phone: true } } } } },
    orderBy: { dueDate: "asc" }, take: 80,
  });
  for (const p of pays) {
    const d = day(p.dueDate.toISOString().slice(0, 10));
    const kind = OFFSETS[d];
    if (!kind || !ok[kind]) continue;
    const key = `pnotice:${p.id}:${d}`;
    if (await db.setting.findUnique({ where: { key } })) continue;
    const phone = normalizePhone(p.title.holder.phone || "");
    if (!phone) continue;
    const first = (p.title.holder.name || "").trim().split(/\s+/)[0] || "sócio";
    const value = ((p.valueCents + (p.feeCents || 0)) / 100).toFixed(2).replace(".", ",");
    const vars = [first, `${p.number} de ${p.title.installments}`, value, fmtBrt(p.dueDate), p.invoiceUrl!];
    out.planned.push(`${first} · título ${p.title.number} parcela ${p.number} · ${d >= 0 ? `vence em ${d}d` : `venceu há ${-d}d`}`);
    if (opts.dry) continue;
    try {
      await sendTemplate(phone, names[kind], "pt_BR", vars);
      await db.setting.create({ data: { key, value: new Date().toISOString() } });
      await db.auditLog.create({ data: { channel: "WHATSAPP", action: "AVISO_PARCELA", detail: `Título ${p.title.number}, parcela ${p.number}: ${kind} (${d} dia(s))` } }).catch(() => {});
      out.sent++;
    } catch (e) { out.errors.push(`${first}: ${(e as Error).message.slice(0, 120)}`); }
  }
  return out;
}
