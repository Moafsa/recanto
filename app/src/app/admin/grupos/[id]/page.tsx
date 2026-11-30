import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { groupUrl, totals } from "@/lib/groups";
import { getPrices } from "@/lib/tickets";
import { Chip, PageHeader } from "../../ui";
import { ST } from "../page";
import { GroupTools, RemoveMember } from "../group-ui";
import GroupCash from "../group-cash";

export const dynamic = "force-dynamic";
const fmtPhone = (p: string | null) => (p ? p.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3") : "—");

export default async function GrupoDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const me = await requirePage(["ADMIN", "STAFF"]);
  const g = await db.group.findUnique({ where: { id: (await params).id }, include: { members: { orderBy: { createdAt: "asc" } } } });
  if (!g) notFound();
  const t = totals(g, g.members);
  const partial = (g.status === "OPEN" || g.status === "INVOICED") && (await db.groupPayment.count({ where: { groupId: g.id, status: "PAID" } })) > 0;
  const seller = g.sellerId ? await db.seller.findUnique({ where: { id: g.sellerId }, select: { name: true } }) : null;
  const fmt = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  return (
    <>
      <PageHeader title={g.name} sub={<>{g.visitDate ? `Visita em ${g.visitDate.split("-").reverse().join("/")} · ` : ""}{seller ? `Vendedor: ${seller.name} · ` : ""}{g.pool ? "Com piscina · " : "Somente parque · "}<Chip tone={partial ? "warn" : ST[g.status]?.[1]}>{partial ? "Pagamento parcial" : ST[g.status]?.[0]}</Chip></>}
        actions={<Link href="/admin/grupos" className="a-btn print:hidden">Todos os grupos</Link>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-4 print:hidden">
        {[["Adultos", String(t.adults)], ["Crianças", String(t.children)], [g.fixedCents != null ? "Total (valor fechado)" : "Total", `${brl(t.totalCents)}${t.corkageCents ? " c/ rolha" : ""}`], ["Entraram", `${g.members.filter((m) => m.enteredAt).length} de ${g.members.length}`]].map(([l, v]) => (
          <div key={l} className="a-card p-4"><div className="a-h">{l}</div><div className="num mt-1.5 text-[22px] font-extrabold leading-none">{v}</div></div>))}
      </div>
      <div className="mb-4 print:hidden"><GroupCash groupId={g.id} isAdmin={me?.role === "ADMIN"} /></div>
      <GroupTools id={g.id} name={g.name} visitDate={g.visitDate ?? ""} note={g.note ?? ""} adult={fmt(g.adultCents)} child={fmt(g.childCents)} discount={fmt(g.discountCents)} fixed={g.fixedCents == null ? "" : fmt(g.fixedCents)} corkage={g.corkageCents > 0} corkagePrice={brl(g.corkageCents || (await getPrices()).corkage)} status={g.status} link={await groupUrl(g.token)} isAdmin={me?.role === "ADMIN"} />
      <h2 className="a-h mb-3 mt-6">Lista de pessoas ({g.members.length})</h2>
      <div className="a-card overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">#</th><th className="p-3">Nome</th><th className="p-3">Telefone</th><th className="p-3">Tipo</th><th className="p-3">Entrada</th><th className="p-3" /></tr></thead>
        <tbody>{g.members.map((m, i) => (<tr key={m.id} className="border-t" style={{ borderColor: "var(--line)" }}><td className="p-3">{i + 1}</td><td className="p-3 font-semibold">{m.name}</td><td className="p-3">{fmtPhone(m.phone)}</td><td className="p-3">{m.kind === "CHILD" ? "Criança" : "Adulto"}</td>
          <td className="p-3">{m.enteredAt ? <Chip tone="ok">{m.enteredAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</Chip> : <span className="a-faint">—</span>}</td>
          <td className="p-3 text-right">{!["PAID", "CANCELLED", "CLOSED"].includes(g.status) && !m.paymentId && <RemoveMember id={g.id} memberId={m.id} name={m.name} />}</td></tr>))}</tbody></table></div>
    </>
  );
}
