import type { Metadata } from "next";
import Image from "next/image";
import { db } from "@/lib/db";
import { brl } from "@/lib/park";
import { fmtBrt } from "@/lib/time";
import { resolveSellerToken, ruleLabel } from "@/lib/sellers";
import { getConfig } from "@/lib/config";
import { Chip } from "@/app/admin/ui";
import CopyLink from "./copy-link";

export const metadata: Metadata = { title: "Painel do vendedor · Recanto da Lagoa", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";
const KIND: Record<string, string> = { TITLE: "Título", RENEWAL: "Renovação", DAILY: "Diária", EXTRA: "Avulsa" };
const ST: Record<string, [string, "ok" | "warn" | "bad" | undefined]> = { PENDING: ["A receber", "warn"], PAYING: ["Em repasse", "warn"], PAID: ["Pago", "ok"], CANCELLED: ["Cancelada", undefined], REVERSED: ["Estornada", "bad"] };
const short = (n?: string | null) => { const p = (n || "").trim().split(/\s+/); return p[0] ? `${p[0]}${p.length > 1 ? ` ${p[p.length - 1][0]}.` : ""}` : "Cliente"; };

// Painel pessoal do vendedor, sem senha: o link assinado é a credencial (somente leitura). O admin pode trocá-lo a qualquer momento.
export default async function VendedorPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const seller = await resolveSellerToken(token);
  const shell = (children: React.ReactNode) => (
    <div className="adm px-4 py-8"><div className="mx-auto w-full max-w-3xl"><div className="mb-6 flex items-center gap-3"><Image src="/brand/icone.png" alt="" width={40} height={40} className="h-10 w-10 rounded-[10px]" /><b>Recanto da Lagoa · Vendedores</b></div>{children}</div></div>
  );
  if (!seller) return shell(<div className="a-card p-7 text-center"><h1 className="text-xl font-extrabold">Link inválido</h1><p className="a-muted mt-2 text-[14px]">Este link não vale mais. Peça um novo ao parque.</p></div>);

  const [sums, commissions, payouts, users, leads, appUrl] = await Promise.all([
    db.commission.groupBy({ by: ["status"], where: { sellerId: seller.id }, _sum: { amountCents: true } }),
    db.commission.findMany({ where: { sellerId: seller.id }, orderBy: { createdAt: "desc" }, take: 60 }),
    db.payout.findMany({ where: { sellerId: seller.id, status: { in: ["SENT", "AWAITING", "UNKNOWN", "PROCESSING"] } }, orderBy: { createdAt: "desc" }, take: 15 }),
    db.user.count({ where: { sellerId: seller.id } }), db.lead.count({ where: { sellerId: seller.id } }), getConfig("APP_URL"),
  ]);
  const sum = (st: string) => sums.find((x) => x.status === st)?._sum.amountCents ?? 0;
  const base = (appUrl || "https://recantodalagoa.com.br").replace(/\/$/, "");
  const link = `${base}/v/${seller.code}`, sale = `${base}/v/${seller.code}/cadastro`;
  return shell(
    <>
      <h1 className="text-2xl font-extrabold">Olá, {seller.name.split(" ")[0]}!</h1>
      {!seller.active && <p className="a-muted mt-1 text-[13px]">Seu link de indicação está pausado: novos clientes não são vinculados, mas o que você já tem a receber continua valendo.</p>}
      {seller.active && (
        <div className="a-card mt-5 flex flex-wrap items-center justify-between gap-3 p-5">
          <div><div className="a-title">Funil de vendas, conversas e tarefas</div><p className="a-muted mt-1 text-[12.5px]">Acompanhe seus clientes, responda as conversas e organize seus retornos.</p></div>
          <a href={`/vendedor/${token}/entrar`} className="a-btn a-btn-primary">Entrar no sistema</a>
        </div>)}
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {[["A receber", brl(sum("PENDING") + sum("PAYING")), seller.pixKey ? "enviado por PIX no fim do dia" : "cadastre sua chave PIX com o parque"], ["Já recebido", brl(sum("PAID")), "PIX enviados"], ["Clientes", String(users + leads), "vinculados a você"]].map(([l, v, n]) => (
          <div key={l} className="a-card p-5"><div className="a-h">{l}</div><div className="num mt-2 text-[24px] font-extrabold leading-none">{v}</div><div className="a-faint mt-1.5 text-xs">{n}</div></div>))}
      </div>
      <div className="a-card mt-4 p-5"><div className="a-title">Seu link de indicação</div>
        <p className="a-muted mt-1 text-[12.5px]">Quem entrar no site por este link fica vinculado a você (por 60 dias, e para sempre depois de comprar). Você ganha <b>{ruleLabel(seller.titleMode, seller.titleValue)}</b> sobre o título (na entrada), nas renovações, e <b>{ruleLabel(seller.dailyMode, seller.dailyValue)}</b> sobre as diárias.</p>
        <CopyLink url={link} /></div>
      <div className="a-card mt-4 p-5"><div className="a-title">Seu link de venda</div>
        <p className="a-muted mt-1 text-[12.5px]">Mande este para o cliente se <b>cadastrar sozinho</b>: ele entra com o WhatsApp (ou Google), escolhe o plano do título e paga. Já fica vinculado a você.</p>
        <CopyLink url={sale} /></div>
      <h2 className="a-h mb-3 mt-8">Suas comissões</h2>
      <div className="a-card overflow-x-auto">{commissions.length === 0 ? <p className="a-muted p-5 text-[13px]">Nada ainda. Divulgue seu link!</p> : (
        <table className="w-full text-[13px]"><tbody>{commissions.map((c) => (
          <tr key={c.id} className="border-t first:border-t-0" style={{ borderColor: "var(--line)" }}><td className="p-3 whitespace-nowrap">{fmtBrt(c.createdAt)}</td><td className="p-3">{short(c.clientName)}</td><td className="p-3">{KIND[c.kind] ?? c.kind}</td><td className="num p-3 text-right font-bold">{brl(c.amountCents)}</td><td className="p-3"><Chip tone={ST[c.status]?.[1]}>{ST[c.status]?.[0] ?? c.status}</Chip></td></tr>))}</tbody></table>)}</div>
      {payouts.length > 0 && (<><h2 className="a-h mb-3 mt-8">Repasses por PIX</h2><div className="a-card overflow-x-auto"><table className="w-full text-[13px]"><tbody>{payouts.map((p) => (
        <tr key={p.id} className="border-t first:border-t-0" style={{ borderColor: "var(--line)" }}><td className="p-3">{fmtBrt(p.createdAt, true)}</td><td className="num p-3 font-bold">{brl(p.amountCents)}</td><td className="p-3 a-muted">{p.status === "SENT" ? "Pago" : p.status === "AWAITING" ? "Aguardando confirmação (ainda não pago)" : "Em conferência"}</td></tr>))}</tbody></table></div></>)}
    </>
  );
}
