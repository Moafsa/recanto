import Link from "next/link";
import { UsersRound } from "lucide-react";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { totals } from "@/lib/groups";
import { brtDate, fmtBrt } from "@/lib/time";
import { Chip, Empty, PageHeader } from "../ui";
import { NewGroup } from "./group-ui";
import { getPrices } from "@/lib/tickets";

export const dynamic = "force-dynamic";
export const ST: Record<string, [string, "ok" | "warn" | "bad" | undefined]> = { OPEN: ["Montando lista", undefined], INVOICED: ["Fatura gerada", "warn"], PAID: ["Quitado", "ok"], CLOSED: ["Encerrado parcial", "warn"], CANCELLED: ["Cancelado", "bad"] };

export default async function Grupos() {
  await requirePage(["ADMIN", "STAFF"]);
  const gs = await db.group.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { members: { select: { kind: true, enteredAt: true } }, payments: { where: { status: "PAID" }, select: { cents: true } } } });
  const today = brtDate();
  const sellers = await db.seller.findMany({ where: { id: { in: gs.map((g) => g.sellerId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader title="Grupos de visitação" sub="Excursões, empresas e igrejas: lista de pessoas, fatura única e QR de entrada. A Pérola monta tudo pelo WhatsApp." actions={<NewGroup split={(await getPrices()).split} />} />
      <div className="a-card overflow-hidden">
        {gs.length === 0 ? <Empty icon={<UsersRound size={20} />} title="Nenhum grupo ainda" hint="O vendedor ou o administrador pode criar pelo WhatsApp (Pérola) ou aqui." /> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Grupo</th><th className="p-3">Visita</th><th className="p-3">Vendedor</th><th className="p-3 text-right">Pessoas</th><th className="p-3 text-right">Entraram</th><th className="p-3 text-right">Total</th><th className="p-3 text-right">Recebido</th><th className="p-3">Situação</th></tr></thead>
            <tbody>{gs.map((g) => { const t = totals(g, g.members); return (
              <tr key={g.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                <td className="p-3"><Link href={`/admin/grupos/${g.id}`} className="font-bold underline-offset-2 hover:underline">{g.name}</Link></td>
                <td className="p-3 whitespace-nowrap">{g.visitDate ? g.visitDate.split("-").reverse().join("/") : "—"}</td><td className="p-3">{sellers.find((s) => s.id === g.sellerId)?.name ?? "—"}</td>
                <td className="num p-3 text-right">{g.members.length}</td><td className="num p-3 text-right">{g.members.filter((m) => m.enteredAt).length}</td><td className="num p-3 text-right font-bold">{brl(t.totalCents)}</td><td className="num p-3 text-right">{brl(g.payments.reduce((s, p) => s + p.cents, 0))}{(g.status === "OPEN" || g.status === "INVOICED") && g.visitDate && g.visitDate < today && t.totalCents > 0 && <span className="block text-xs font-semibold" style={{ color: "var(--warn)" }}>visita passou, com saldo</span>}</td>
                <td className="p-3"><Chip tone={(g.status === "OPEN" || g.status === "INVOICED") && g.payments.length ? "warn" : ST[g.status]?.[1]}>{(g.status === "OPEN" || g.status === "INVOICED") && g.payments.length ? "Pagamento parcial" : ST[g.status]?.[0] ?? g.status}</Chip><span className="a-faint ml-2 text-xs">{fmtBrt(g.createdAt)}</span></td></tr>); })}</tbody></table></div>)}
      </div>
    </>
  );
}
