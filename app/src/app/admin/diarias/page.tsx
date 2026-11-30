import { Ticket } from "lucide-react";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { brtDate } from "@/lib/time";
import { activeSellers } from "@/lib/reassign";
import { METHOD } from "@/lib/pay-labels";
import { Empty, PageHeader } from "../ui";
import PassSeller from "./seller-select";

export const dynamic = "force-dynamic";
const ST: Record<string, string> = { PENDING: "a pagar", PAYING: "em repasse", PAID: "paga", REVERSED: "estornada" };

export default async function Diarias({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await requirePage(["ADMIN"]);
  const q = (await searchParams).d, date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : brtDate();
  const passes = await db.dayPass.findMany({ where: { date }, orderBy: { createdAt: "desc" }, include: { people: { select: { pool: true } } } });
  const entries = await db.entry.findMany({ where: { passId: { in: passes.map((p) => p.id) } }, select: { id: true, passId: true, kind: true, valueCents: true } });
  const comms = await db.commission.findMany({ where: { entryId: { in: entries.map((e) => e.id) }, status: { not: "CANCELLED" } } });
  const staff = new Map((await db.user.findMany({ where: { id: { in: passes.map((p) => p.staffId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const sellers = await activeSellers();
  return (
    <>
      <PageHeader title="Diárias" sub={`Ingressos vendidos em ${date.split("-").reverse().join("/")}. Aqui o administrador muda o vendedor de uma venda.`}
        actions={<form action="/admin/diarias" className="flex gap-2"><input type="date" name="d" defaultValue={date} className="a-input w-40" aria-label="Dia" /><button className="a-btn">Ver dia</button></form>} />
      <div className="a-card overflow-hidden">
        {passes.length === 0 ? <Empty icon={<Ticket size={20} />} title="Nenhuma diária neste dia" hint="As vendas da portaria aparecem aqui." /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-[13px]"><thead><tr className="a-faint text-left text-xs">{["Hora", "Família", "Pessoas", "Valor", "Forma", "Registrada por", "Comissão", "Vendedor"].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
            <tbody>{passes.map((p) => {
              const ids = entries.filter((e) => e.passId === p.id), extra = ids.filter((e) => e.kind === "UPGRADE").reduce((s, e) => s + (e.valueCents ?? 0), 0);
              const mine = comms.filter((c) => ids.some((e) => e.id === c.entryId));
              return (
                <tr key={p.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                  <td className="num p-3">{p.createdAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</td>
                  <td className="p-3 font-semibold">{p.holderName}{p.phone && <span className="a-faint block text-xs font-normal">{p.phone}</span>}</td>
                  <td className="p-3">{p.people.length} ({p.people.filter((x) => x.pool).length} com piscina)</td>
                  <td className="num p-3 font-bold">{brl(p.totalCents + extra)}{extra > 0 && <span className="a-faint block text-xs font-normal">inclui {brl(extra)} de diferença</span>}</td>
                  <td className="p-3">{METHOD[p.payment] ?? p.payment}</td><td className="p-3">{(p.staffId && staff.get(p.staffId)) || "—"}</td>
                  <td className="p-3">{mine.length ? `${brl(mine.reduce((s, c) => s + c.amountCents, 0))} · ${[...new Set(mine.map((c) => ST[c.status] ?? c.status))].join(", ")}` : "—"}</td>
                  <td className="p-3"><PassSeller id={p.id} current={p.sellerId ?? ""} family={p.holderName} sellers={sellers} /></td>
                </tr>);
            })}</tbody></table></div>)}
      </div>
    </>
  );
}
