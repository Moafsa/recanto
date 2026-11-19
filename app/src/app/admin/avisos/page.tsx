import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pendingNotices } from "@/lib/notices";
import { fmtBrt } from "@/lib/time";
import Notices, { type AuditRow, type NoticeRow } from "../notices";
import { PageHeader } from "../ui";

export const dynamic = "force-dynamic";

export default async function Avisos() {
  if (!(await requireUser(["ADMIN"]))) redirect("/admin");
  const now = new Date();
  const notices: NoticeRow[] = (await pendingNotices(now)).map((n) => ({ id: n.id, kind: n.kind, text: n.text, from: n.startsAt ? fmtBrt(n.startsAt, true) : "agora", to: n.endsAt ? fmtBrt(n.endsAt, true) : "ser encerrado", state: n.startsAt && n.startsAt > now ? "agendado" : "vigente" }));
  const audit: AuditRow[] = (await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 60 })).map((a) => ({ id: a.id, when: fmtBrt(a.createdAt, true), channel: a.channel, action: a.action, detail: a.detail }));
  return (<><PageHeader title="Pérola e avisos" sub="Promoções e regras temporárias que a assistente segue nas conversas, e o histórico do que ela alterou." /><Notices notices={notices} audit={audit} /></>);
}
