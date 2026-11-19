import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { brl } from "@/lib/park";
import { depState } from "@/lib/rules";
import { NewMember } from "../forms";
import MembersList, { type MTitle } from "../members";
import { PageHeader } from "../ui";

export const dynamic = "force-dynamic";
const dt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

const PAGE = 20;
const SORTS: Record<string, object> = {
  recent: { number: "desc" },
  name: { holder: { name: "asc" } },
  validity: { validUntil: "asc" },
};

export default async function Socios({ searchParams }: { searchParams: Promise<{ q?: string; st?: string; page?: string; sort?: string }> }) {
  const me = await requireUser(["ADMIN", "STAFF"]);
  const sp = await searchParams;
  const q = (sp.q || "").trim().slice(0, 80);
  const st = ["PENDING", "ACTIVE", "OVERDUE", "EXPIRED", "CANCELLED"].includes(sp.st || "") ? sp.st! : "ALL";
  const sort = sp.sort && SORTS[sp.sort] ? sp.sort : "recent";
  const digits = q.replace(/\D/g, "");
  const where: any = {
    ...(st !== "ALL" ? { status: st } : {}),
    ...(q ? { OR: [
      { holder: { name: { contains: q, mode: "insensitive" } } },
      { holder: { email: { contains: q, mode: "insensitive" } } },
      { code: { contains: q, mode: "insensitive" } },
      { dependents: { some: { name: { contains: q, mode: "insensitive" } } } },
      ...(digits.length >= 3 ? [{ holder: { phone: { contains: digits } } }, { holder: { cpf: { contains: digits } } }, ...(digits.length <= 6 ? [{ number: Number(digits) }] : [])] : []),
    ] } : {}),
  };
  const total = await db.title.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(Math.max(1, Number(sp.page) || 1), pages);
  const [titles, byStatus, allDeps] = await Promise.all([
    db.title.findMany({ where, include: { holder: true, dependents: true, acceptances: { orderBy: { acceptedAt: "desc" }, take: 1 }, payments: { orderBy: [{ kind: "asc" }, { number: "asc" }] } }, orderBy: SORTS[sort] as any, skip: (page - 1) * PAGE, take: PAGE }),
    db.title.groupBy({ by: ["status"], _count: true }),
    db.dependent.findMany({ select: { relation: true, birthDate: true, title: { select: { status: true } } } }),
  ]);
  const count = (s: string) => byStatus.find((x) => x.status === s)?._count ?? 0;
  const active = allDeps.filter((d) => d.title.status === "ACTIVE");
  const stats = {
    titles: byStatus.reduce((n, x) => n + x._count, 0), active: count("ACTIVE"), overdue: count("OVERDUE"),
    people: count("ACTIVE") + active.filter((d) => !depState(d).blocked).length,
    blocked: allDeps.filter((d) => depState(d).blocked).length,
    byStatus: Object.fromEntries(byStatus.map((x) => [x.status, x._count])),
  };
  const mTitles: MTitle[] = titles.map((t) => ({
    id: t.id, code: t.code ?? String(t.number).padStart(3, "0"), holderId: t.holderId, number: t.number, holder: t.holder.name || "Sem nome", phone: t.holder.phone || "", email: t.holder.email || "", cpf: t.holder.cpf || "",
    validUntil: t.validUntil ? t.validUntil.toISOString() : null, contract: t.acceptances[0] ? { version: t.acceptances[0].version, at: t.acceptances[0].acceptedAt.toISOString(), ip: t.acceptances[0].ip, ua: t.acceptances[0].userAgent, hash: t.acceptances[0].bodyHash, scrolled: t.acceptances[0].scrolledToEnd, method: t.acceptances[0].method } : null, lot: t.lot, plan: `Entrada ${brl(t.entryCents)} + ${t.installments}x ${brl(t.installmentCents)}`, status: t.status, since: dt(t.createdAt), notes: t.notes || "", installments: t.installments,
    payments: t.payments.map((p) => ({ id: p.id, kind: p.kind, number: p.number, valueCents: p.valueCents, due: dt(p.dueDate), status: p.status, billingType: p.billingType, asaas: !!p.asaasId, invoiceUrl: p.invoiceUrl })),
    deps: t.dependents.map((d) => ({ id: d.id, name: d.name, relation: d.relation, birthDate: d.birthDate ? d.birthDate.toISOString() : null, cpf: d.cpf })),
  }));
  return (
    <>
      <PageHeader title="Sócios e títulos" sub="Titulares, dependentes, plano e andamento dos pagamentos." actions={<NewMember />} />
      <MembersList titles={mTitles} initialQ={q} initialSt={st} sort={sort} page={page} pages={pages} total={total} pageSize={PAGE} stats={stats} isAdmin={me?.role === "ADMIN"} />
    </>
  );
}
