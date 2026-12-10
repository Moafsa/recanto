import { Handshake } from "lucide-react";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { getConfig } from "@/lib/config";
import { brl } from "@/lib/park";
import { fmtBrt } from "@/lib/time";
import { payoutEnabled, payoutHour, makeSellerToken } from "@/lib/sellers";
import { PERIODS, STAGES, emptyStat, periodStart, sellerStats } from "@/lib/seller-stats";
import Link from "next/link";
import { Chip, Empty, PageHeader } from "../ui";
import { Sellers, type SellerRow, type PayoutRow } from "./sellers-ui";
import { ManualPix, type ManualPixRow } from "./manual-pix";
import { MANUAL_PIX_MAX_CENTS } from "@/lib/manual-pix";
import { PlatformCard } from "./platform-card";
import { platformAccount, platformSettings, splitPercent, syncPlatformFees } from "@/lib/platform";

export const dynamic = "force-dynamic";
const SHORT: Record<string, string> = { CONTACTED: "Contato", NEGOTIATING: "Negoc.", NEW: "Novos", WON: "Fech.", LOST: "Perd." };
const KIND: Record<string, string> = { TITLE: "Título", RENEWAL: "Renovação", DAILY: "Diária", EXTRA: "Avulsa" };
const ST: Record<string, [string, "ok" | "warn" | "bad" | undefined]> = {
  PENDING: ["A pagar", "warn"], PAYING: ["Em repasse", "warn"], PAID: ["Pago", "ok"], CANCELLED: ["Cancelada", undefined], REVERSED: ["Estornada após pago", "bad"],
};

export default async function Vendedores({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requirePage(["ADMIN"]);
  const sp = await searchParams;
  const per = PERIODS.some(([k]) => k === sp.p) ? sp.p! : "mes";
  const stats = await sellerStats(periodStart(per));
  const [sellers, sums, clientCounts, leadCounts, commissions, payouts, enabled, hour, appUrl] = await Promise.all([
    db.seller.findMany({ where: { isPlatform: false }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.commission.groupBy({ by: ["sellerId", "status"], _sum: { amountCents: true } }),
    db.user.groupBy({ by: ["sellerId"], where: { sellerId: { not: null } }, _count: true }),
    db.lead.groupBy({ by: ["sellerId"], where: { sellerId: { not: null } }, _count: true }),
    db.commission.findMany({ where: { seller: { isPlatform: false } }, orderBy: { createdAt: "desc" }, take: 80, include: { seller: { select: { name: true } } } }),
    db.payout.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { seller: { select: { name: true } } } }),
    payoutEnabled(), payoutHour(), getConfig("APP_URL"),
  ]);
  const mpx = await db.manualPix.findMany({ orderBy: { createdAt: "desc" }, take: 15 });
  const mpRows: ManualPixRow[] = mpx.map((m) => ({ id: m.id, amount: m.amountCents, key: m.pixKey.includes("@") ? m.pixKey : m.pixKey.length > 6 ? m.pixKey.slice(0, 3) + "…" + m.pixKey.slice(-3) : m.pixKey, type: m.pixKeyType, note: m.note ?? "", status: m.status, at: fmtBrt(m.createdAt, true), by: m.byName ?? "", error: m.error ?? "" }));
  await syncPlatformFees().catch((e) => console.error("[plataforma]", e));
  const acc = await platformAccount(), cfg = await platformSettings();
  const platItems = acc ? await db.commission.findMany({ where: { sellerId: acc.id }, orderBy: { createdAt: "desc" }, take: 30 }) : [];
  const platSum = acc ? await db.commission.groupBy({ by: ["status"], where: { sellerId: acc.id }, _sum: { amountCents: true } }) : [];
  const ps = (st: string) => platSum.find((x) => x.status === st)?._sum.amountCents ?? 0;
  const platform = { id: acc?.id ?? null, percent: await splitPercent(), enabled: cfg.enabled, outside: cfg.outside, pixKey: acc?.pixKey ?? "", pixKeyType: acc?.pixKeyType ?? "", pending: ps("PENDING"), paying: ps("PAYING"), paid: ps("PAID"), items: platItems.map((c) => ({ id: c.id, at: fmtBrt(c.createdAt), label: c.clientName ?? "—", base: c.baseCents, amount: c.amountCents, status: c.status })) };
  const base = (appUrl || "https://recantodalagoa.com.br").replace(/\/$/, "");
  const sum = (id: string, st: string) => sums.find((x) => x.sellerId === id && x.status === st)?._sum.amountCents ?? 0;
  const rows: SellerRow[] = sellers.map((s) => ({
    id: s.id, name: s.name, code: s.code, link: `${base}/v/${s.code}`, sale: `${base}/v/${s.code}/cadastro`, access: `${base}/vendedor/${makeSellerToken(s.id, s.linkVer)}`, phone: s.phone ?? "", email: s.email ?? "", pixKey: s.pixKey ?? "", pixKeyType: s.pixKeyType ?? "",
    active: s.active, canReceive: s.canReceive, titleMode: s.titleMode, titleValue: s.titleValue, dailyMode: s.dailyMode, dailyValue: s.dailyValue, notes: s.notes ?? "",
    clients: (clientCounts.find((c) => c.sellerId === s.id)?._count ?? 0) + (leadCounts.find((c) => c.sellerId === s.id)?._count ?? 0),
    pending: sum(s.id, "PENDING"), paying: sum(s.id, "PAYING"), paid: sum(s.id, "PAID"),
  }));
  const pend = rows.reduce((a, r) => a + r.pending, 0);
  const pays: PayoutRow[] = payouts.map((p) => ({ id: p.id, seller: p.seller.name, amount: p.amountCents, status: p.status, at: p.manual && p.paidAt ? fmtBrt(p.paidAt) : fmtBrt(p.createdAt, true), manual: p.manual, error: p.error ?? "" }));
  return (
    <>
      <PageHeader title="Vendedores" sub="Link de afiliado, comissão sobre títulos e diárias e repasse diário por PIX." />
      <div className="grid gap-4 sm:grid-cols-3">
        {[["A pagar hoje", brl(pend), "soma de todos os vendedores"], ["Vendedores ativos", String(rows.filter((r) => r.active).length), `${rows.length} cadastrado${rows.length === 1 ? "" : "s"}`], ["Repasse automático", enabled ? `Ligado · ${hour}h` : "Desligado", "PIX via API do Asaas, uma vez por dia"]].map(([l, v, n]) => (
          <div key={l} className="a-card p-5"><div className="a-h">{l}</div><div className="num mt-2 text-[24px] font-extrabold leading-none">{v}</div><div className="a-faint mt-1.5 text-xs">{n}</div></div>))}
      </div>
      <h2 className="a-h mb-3 mt-8">Desempenho</h2>
      <div className="mb-3 flex flex-wrap gap-1.5">{PERIODS.map(([k, l]) => (<Link key={k} href={`/admin/vendedores?p=${k}`} className={`a-chip h-8 px-3.5 text-[12.5px] ${per === k ? "brand" : ""}`}>{l}</Link>))}<span className="a-faint ml-2 self-center text-xs">Vendas e comissão no período; funil é a situação de hoje.</span></div>
      <div className="a-card mb-8 overflow-x-auto">
        {rows.length === 0 ? <p className="a-muted p-5 text-[13px]">Cadastre vendedores para ver o desempenho.</p> : (
          <table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="px-2 py-3">Vendedor</th><th className="px-2 py-3 text-right">Leads</th>{STAGES.map(([k, l]) => <th key={k} className="px-2 py-3 text-right">{SHORT[k] ?? l}</th>)}<th className="px-2 py-3 text-right">Conversão</th><th className="px-2 py-3 text-right">Clientes</th><th className="px-2 py-3 text-right">Títulos</th><th className="px-2 py-3 text-right">Renov.</th><th className="px-2 py-3 text-right">Diárias</th><th className="px-2 py-3 text-right">Vendido</th><th className="px-2 py-3 text-right">Comissão</th></tr></thead>
            <tbody>{rows.map((r) => { const st = stats.get(r.id) ?? emptyStat(); const won = st.byStage.WON ?? 0; return (
              <tr key={r.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                <td className="px-2 py-3 font-bold"><Link href={`/admin/vendedores/${r.id}?p=${per}`} className="underline-offset-2 hover:underline">{r.name}</Link>{!r.active && <span className="a-faint ml-1 text-xs font-normal">(inativo)</span>}</td>
                <td className="num px-2 py-3 text-right">{st.leads}</td>{STAGES.map(([k]) => <td key={k} className="num px-2 py-3 text-right">{st.byStage[k] ?? 0}</td>)}
                <td className="num px-2 py-3 text-right">{st.leads ? `${Math.round((won / st.leads) * 100)}%` : "—"}</td><td className="num px-2 py-3 text-right">{st.clients}</td>
                <td className="num px-2 py-3 text-right">{st.titles}</td><td className="num px-2 py-3 text-right">{st.renewals}</td><td className="num px-2 py-3 text-right">{st.dailies}</td>
                <td className="num px-2 py-3 text-right">{brl(st.titlesBase + st.renewalsBase + st.dailiesBase)}</td><td className="num px-2 py-3 text-right font-bold">{brl(st.commission)}</td></tr>); })}</tbody></table>)}
      </div>
      <div className="mt-6"><ManualPix rows={mpRows} max={MANUAL_PIX_MAX_CENTS} /></div>
      <Sellers sellers={rows} payouts={pays} enabled={enabled} hour={hour} />
      <PlatformCard p={platform} />
      <h2 className="a-h mb-3 mt-10">Comissões recentes</h2>
      <div className="a-card overflow-hidden">
        {commissions.length === 0 ? <Empty icon={<Handshake size={20} />} title="Nenhuma comissão ainda" hint="Aparecem quando um cliente de um vendedor paga a entrada do título, uma renovação ou uma diária." /> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-3">Data</th><th className="p-3">Vendedor</th><th className="p-3">Cliente</th><th className="p-3">Tipo</th><th className="p-3 text-right">Base</th><th className="p-3">Taxa</th><th className="p-3 text-right">Comissão</th><th className="p-3">Situação</th></tr></thead>
            <tbody>{commissions.map((c) => (<tr key={c.id} className="border-t" style={{ borderColor: "var(--line)" }}>
              <td className="p-3 whitespace-nowrap">{fmtBrt(c.createdAt)}</td><td className="p-3">{c.seller.name}</td><td className="p-3">{c.clientName || "—"}</td><td className="p-3">{KIND[c.kind] ?? c.kind}</td>
              <td className="num p-3 text-right">{brl(c.baseCents)}</td><td className="p-3">{c.rate}</td><td className="num p-3 text-right font-bold">{brl(c.amountCents)}</td>
              <td className="p-3"><Chip tone={ST[c.status]?.[1]}>{ST[c.status]?.[0] ?? c.status}</Chip></td></tr>))}</tbody></table></div>)}
      </div>
    </>
  );
}
