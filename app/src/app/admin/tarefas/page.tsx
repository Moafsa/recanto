import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { taskWhere } from "@/lib/seller-scope";
import { PageHeader } from "../ui";
import Tasks, { type TaskRow } from "./tasks";

export const dynamic = "force-dynamic";

export default async function Tarefas() {
  const me = await requirePage(["ADMIN", "STAFF", "SELLER"]);
  const [open, done] = await Promise.all([
    db.task.findMany({ where: { doneAt: null, ...taskWhere(me) }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { lead: { select: { id: true, name: true, phone: true } } }, take: 300 }),
    db.task.findMany({ where: { doneAt: { not: null }, ...taskWhere(me) }, orderBy: { doneAt: "desc" }, include: { lead: { select: { id: true, name: true, phone: true } } }, take: 15 }),
  ]);
  const row = (t: (typeof open)[number]): TaskRow => ({ id: t.id, text: t.text, dueAt: t.dueAt?.toISOString() ?? null, doneAt: t.doneAt?.toISOString() ?? null, leadId: t.lead?.id ?? null, leadName: t.lead ? t.lead.name || t.lead.phone || "Sem nome" : null });
  return (
    <>
      <PageHeader title="Tarefas e retornos" sub="O que precisa ser feito, em ordem de prazo. Retornos de leads aparecem aqui automaticamente." />
      <Tasks open={open.map(row)} done={done.map(row)} />
    </>
  );
}
