import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { brl } from "@/lib/park";
import { fmtBrt } from "@/lib/time";
import { leadStatus } from "@/lib/labels";
import { PERIODS, STAGES, emptyStat, periodStart, sellerStats } from "@/lib/seller-stats";
import { Chip, PageHeader } from "../../ui";

export const dynamic = "force-dynamic";
const KIND: Record<string, string> = { TITLE: "Título", RENEWAL: "Renovação", DAILY: "Diária", EXTRA: "Avulsa" };
const ST: Record<string, string> = { PENDING: "A pagar", PAYING: "Em repasse", PAID: "Pago", CANCELLED: "Cancelada", REVERSED: "Estornada" };
const tone = (s: string) => (s === "WON" ? "ok" : s === "LOST" ? "bad" : s === "NEGOTIATING" ? "warn" : undefined) as "ok" | "bad" | "warn" | undefined;

export default async function VendedorDetalhe({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string }> }) {
  await requirePage(["ADMIN"]);
  const { id } = await params, sp = await searchParams;
  const seller = await db.seller.findUnique({ where: { id } });
  if (!seller) notFound();
  const per = PERIODS.some(([k]) => k === sp.p) ? sp.p! : "mes", start = periodStart(per);
  const [stats, leads, comms] = await Promise.all([
    sellerStats(start, id),
    db.lead.findMany({ where: { sellerId: id }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, name: true, phone: true, status: true, interest: true, createdAt: true, updatedAt: true } }),
    db.commission.findMany({ where: { sellerId: id, ...(start ? { createdAt: { gte: start } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  const st = stats.get(id) ?? emptyStat(), won = st.byStage.WON ?? 0;
  const kpis: [string, string, string][] = [
    ["Leads vinculados", String(st.leads), `${st.clients} cliente(s) com cadastro`], ["Conversão", st.leads ? `${Math.round((won / st.leads) * 100)}%` : "—", `${won} fechado(s)`],
    ["Títulos vendidos", String(st.titles), brl(st.titlesBase)], ["Renovações", String(st.renewals), brl(st.renewalsBase)], ["Diárias", String(st.dailies), brl(st.dailiesBase)], ["Faturas avulsas", String(st.extras), brl(st.extrasBase)],
    ["Comissão no período", brl(st.commission), `a pagar ${brl(st.pending)} · pago ${brl(st.paid)} (total)`],
  ];
  return (
    <>
      <PageHeader title={seller.name} sub={<>{seller.active ? "Vendedor ativo" : "Inativo"} · código <b>{seller.code}</b></>} actions={<Link href={`/admin/vendedores?p=${per}`} className="a-btn">Todos os vendedores</Link>} />
      <div className="mb-4 flex flex-wrap gap-1.5">{PERIODS.map(([k, l]) => (<Link key={k} href={`/admin/vendedores/${id}?p=${k}`} className={`a-chip h-8 px-3.5 text-[12.5px] ${per === k ? "brand" : ""}`}>{l}</Link>))}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{kpis.map(([l, v, n]) => (<div key={l} className="a-card p-5"><div className="a-h">{l}</div><div className="num mt-2 text-[24px] font-extrabold leading-none">{v}</div><div className="a-faint mt-1.5 text-xs">{n}</div></div>))}</div>
      <h2 className="a-h mb-3 mt-8">Funil de hoje</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{STAGES.map(([k, l]) => (<div key={k} className="a-card p-4"><div className="a-h">{l}</div><div className="num mt-1.5 text-[22px] font-extrabold leading-none">{st.byStage[k] ?? 0}</div></div>))}</div>
      <h2 className="a-h mb-3 mt-8">Leads e clientes ({leads.length}{leads.length === 300 ? "+" : ""})</h2>
      <div className="a-card overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Nome</th><th className="p-3">Telefone</th><th className="p-3">Etapa</th><th className="p-3">Criado</th><th className="p-3">Última atividade</th></tr></thead>
        <tbody>{leads.map((l) => (<tr key={l.id} className="border-t" style={{ borderColor: "var(--line)" }}><td className="p-3 font-semibold">{l.name || "Sem nome"}</td><td className="p-3">{l.phone ?? "—"}</td><td className="p-3"><Chip tone={tone(l.status)}>{leadStatus[l.status] ?? l.status}</Chip></td><td className="p-3 whitespace-nowrap">{fmtBrt(l.createdAt)}</td><td className="p-3 whitespace-nowrap">{fmtBrt(l.updatedAt)}</td></tr>))}
          {leads.length === 0 && <tr><td colSpan={5} className="a-muted p-5">Nenhum lead vinculado ainda.</td></tr>}</tbody></table></div>
      <h2 className="a-h mb-3 mt-8">Comissões no período ({comms.length})</h2>
      <div className="a-card overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Data</th><th className="p-3">Cliente</th><th className="p-3">Tipo</th><th className="p-3 text-right">Base</th><th className="p-3">Taxa</th><th className="p-3 text-right">Comissão</th><th className="p-3">Situação</th></tr></thead>
        <tbody>{comms.map((c) => (<tr key={c.id} className="border-t" style={{ borderColor: "var(--line)" }}><td className="p-3 whitespace-nowrap">{fmtBrt(c.createdAt)}</td><td className="p-3">{c.clientName || "—"}</td><td className="p-3">{KIND[c.kind] ?? c.kind}</td><td className="num p-3 text-right">{brl(c.baseCents)}</td><td className="p-3">{c.rate}</td><td className="num p-3 text-right font-bold">{brl(c.amountCents)}</td><td className="p-3">{ST[c.status] ?? c.status}</td></tr>))}
          {comms.length === 0 && <tr><td colSpan={7} className="a-muted p-5">Sem comissões neste período.</td></tr>}</tbody></table></div>
    </>
  );
}
