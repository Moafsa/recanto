import Link from "next/link";
import { ExternalLink, Phone, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { L, billing, payKind, payStatus } from "@/lib/labels";
import { ago, fmtBrt } from "@/lib/time";
import { Avatar, Chip, Empty, PageHeader, cx } from "../ui";

export const dynamic = "force-dynamic";
const FILTERS: [string, string][] = [["ALL", "Todas"], ["PENDING", "Pendentes"], ["OVERDUE", "Vencidas"], ["RECEIVED", "Pagas"], ["CANCELLED", "Canceladas"]];
const tone = (s: string) => (s === "RECEIVED" ? "ok" : s === "OVERDUE" ? "bad" : s === "PENDING" ? "warn" : undefined) as "ok" | "bad" | "warn" | undefined;

export default async function Cobrancas({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  await requirePage(["ADMIN", "STAFF"]);
  const sp = await searchParams;
  const s = FILTERS.some(([k]) => k === sp.s) ? sp.s! : "ALL";
  const q = (sp.q || "").trim();
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [rows, recMonth, pend, over] = await Promise.all([
    db.payment.findMany({
      where: { ...(s !== "ALL" ? { status: s } : {}), ...(q ? { title: { holder: { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/\D/g, "") || "§" } }] } } } : {}) },
      include: { title: { include: { holder: true } } }, orderBy: [{ dueDate: "asc" }], take: 400,
    }),
    db.payment.aggregate({ where: { status: "RECEIVED", paidAt: { gte: monthStart } }, _sum: { valueCents: true }, _count: true }),
    db.payment.aggregate({ where: { status: "PENDING" }, _sum: { valueCents: true }, _count: true }),
    db.payment.aggregate({ where: { status: "OVERDUE" }, _sum: { valueCents: true }, _count: true }),
  ]);
  const extras = await db.extraInvoice.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const who = new Map((await db.user.findMany({ where: { id: { in: extras.map((x) => x.createdById).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const sellerName = new Map((await db.seller.findMany({ select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  const kpis = [
    { l: "Recebido no mês", v: brl(recMonth._sum.valueCents ?? 0), n: `${recMonth._count} pagamento${recMonth._count === 1 ? "" : "s"}` },
    { l: "A receber", v: brl(pend._sum.valueCents ?? 0), n: `${pend._count} parcela${pend._count === 1 ? "" : "s"} a vencer` },
    { l: "Vencido", v: brl(over._sum.valueCents ?? 0), n: `${over._count} parcela${over._count === 1 ? "" : "s"}`, bad: over._count > 0 },
  ];
  const href = (k: string) => `/admin/cobrancas?s=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  return (
    <>
      <PageHeader title="Cobranças" sub="Entradas e parcelas dos títulos e faturas avulsas."
        actions={<a href="/api/admin/export?tipo=pagamentos" className="a-btn">Exportar planilha</a>} />
      <div className="grid gap-4 sm:grid-cols-3">{kpis.map((k) => (
        <div key={k.l} className="a-card p-5"><div className="a-h">{k.l}</div><div className="num mt-2 text-[26px] font-extrabold leading-none" style={{ color: k.bad ? "var(--bad)" : undefined }}>{k.v}</div><div className="a-faint mt-1.5 text-xs">{k.n}</div></div>))}</div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">{FILTERS.map(([k, l]) => (
          <Link key={k} href={href(k)} className={cx("a-chip h-8 px-3.5 text-[12.5px]", s === k && "brand")} style={s === k ? undefined : { cursor: "pointer" }}>{l}</Link>))}</div>
        <form action="/admin/cobrancas" className="flex gap-2"><input type="hidden" name="s" value={s} />
          <input name="q" defaultValue={q} placeholder="Buscar titular ou telefone" className="a-input w-64" /><button className="a-btn">Buscar</button></form>
      </div>

      <div className="a-card mt-4 overflow-hidden">
        {rows.length === 0 ? <Empty icon={<Wallet size={20} />} title="Nenhuma cobrança encontrada" hint={s !== "ALL" || q ? "Tente outro filtro ou busca." : "As cobranças aparecem aqui quando um título é contratado."} /> : (
          <div className="scroll-thin max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[860px]">
              <thead><tr>{["Titular", "Título", "Cobrança", "Valor", "Vencimento", "Forma", "Situação", ""].map((h) => <th key={h} className="a-th">{h}</th>)}</tr></thead>
              <tbody>{rows.map((p) => {
                const h = p.title.holder; const name = h.name || h.phone || "Sem nome";
                return (
                  <tr key={p.id} className="a-tr">
                    <td className="a-td"><Link href={`/admin/socios?q=${encodeURIComponent(h.name || h.phone || "")}`} className="flex items-center gap-3 font-semibold hover:underline"><Avatar name={name} size={30} />{name}</Link></td>
                    <td className="a-td num">{p.title.code ?? String(p.title.number).padStart(3, "0")}</td>
                    <td className="a-td">{payKind(p.kind, p.number, p.title.installments)}</td>
                    <td className="a-td num font-bold">{brl(p.valueCents + p.feeCents)}{p.feeCents > 0 && <span className="a-faint ml-1.5 text-xs font-medium" title="Taxa do cartão paga pelo cliente">(inclui {brl(p.feeCents)} de taxa)</span>}</td>
                    <td className="a-td"><span className="num">{fmtBrt(p.dueDate)}</span>{p.status === "OVERDUE" && <span className="ml-2 text-xs" style={{ color: "var(--bad)" }}>{ago(p.dueDate)}</span>}</td>
                    <td className="a-td a-muted">{L(billing, p.billingType)}</td>
                    <td className="a-td"><Chip tone={tone(p.status)}>{payStatus[p.status] ?? p.status}</Chip></td>
                    <td className="a-td"><div className="flex justify-end gap-1">
                      {p.invoiceUrl && p.status !== "RECEIVED" && p.status !== "CANCELLED" && <a href={p.invoiceUrl} target="_blank" rel="noopener" className="a-icon-btn" aria-label="Abrir fatura" title="Abrir fatura"><ExternalLink size={15} /></a>}
                      {h.phone && p.status !== "RECEIVED" && p.status !== "CANCELLED" && <a href={`https://wa.me/${h.phone}`} target="_blank" rel="noopener" className="a-icon-btn" aria-label="Chamar no WhatsApp" title="WhatsApp"><Phone size={15} /></a>}
                    </div></td>
                  </tr>);
              })}</tbody>
            </table>
          </div>
        )}
      </div>
      <h2 className="a-h mb-3 mt-8">Faturas avulsas (últimas 100)</h2>
      <div className="a-card overflow-x-auto">
        {extras.length === 0 ? <p className="a-muted px-5 py-6 text-[13px]">Nenhuma ainda. O vendedor ou o administrador cria pela Pérola.</p> : (
          <table className="w-full min-w-[860px]"><thead><tr>{["Criada", "Quem paga", "Descrição", "Valor", "Rolha", "Criada por", "Comissão para", "Situação", ""].map((h) => <th key={h} className="a-th">{h}</th>)}</tr></thead>
            <tbody>{extras.map((x) => (
              <tr key={x.id} className="a-tr"><td className="a-td num">{fmtBrt(x.createdAt)}</td><td className="a-td font-semibold">{x.name}</td><td className="a-td">{x.description}</td><td className="a-td num font-bold">{brl(x.invoiceCents)}</td><td className="a-td num">{x.corkageCents ? brl(x.corkageCents) : "—"}</td>
                <td className="a-td a-muted">{(x.createdById && who.get(x.createdById)) || "—"}</td><td className="a-td a-muted">{(x.sellerId && sellerName.get(x.sellerId)) || "—"}</td>
                <td className="a-td"><Chip tone={x.status === "PAID" ? "ok" : x.status === "OPEN" ? "warn" : undefined}>{x.status === "PAID" ? "Paga" : x.status === "OPEN" ? "Em aberto" : "Cancelada"}</Chip></td>
                <td className="a-td">{x.status === "OPEN" && <a href={x.invoiceUrl} target="_blank" rel="noopener" className="a-icon-btn" aria-label="Abrir fatura" title="Abrir fatura"><ExternalLink size={15} /></a>}</td></tr>))}</tbody></table>)}
      </div>
      {rows.length === 400 && <p className="a-faint mt-3 text-xs">Mostrando as 400 primeiras. Use a busca ou a exportação para ver tudo.</p>}
    </>
  );
}
