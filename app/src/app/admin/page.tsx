import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CheckCircle2, CircleDollarSign, MessageCircle, Phone, Plus, Sparkles, TrendingUp, UserPlus, Users } from "lucide-react";
import { requireUser } from "@/lib/session";
import { dashboard, type Dash } from "@/lib/crm";
import { brl } from "@/lib/park";
import { interest as interestL, source as sourceL, channel as channelL } from "@/lib/labels";
import { ago, brlShort, brtHour, dueLabel } from "@/lib/time";
import { Bars, Donut, Funnel, Ring, Spark } from "./charts";
import { Chip, Delta, Empty, PageHeader, cx } from "./ui";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

const LEGACY: Record<string, string> = { leads: "/admin/pipeline", socios: "/admin/socios", pagamentos: "/admin/cobrancas", conversas: "/admin/inbox", avisos: "/admin/avisos", integracoes: "/admin/integracoes", config: "/admin/config" };

function Tile({ label, value, delta, spark, hint, invert, icon }: { label: string; value: string; delta?: number | null; spark?: number[]; hint?: string; invert?: boolean; icon: React.ReactNode }) {
  return (
    <div className="a-card flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between">
        <span className="a-h">{label}</span>
        <span className="a-muted">{icon}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="num text-[30px] font-extrabold leading-none tracking-tight">{value}</div>
        {delta !== undefined && <div className="pb-1"><Delta value={delta} invert={invert} /></div>}
      </div>
      <div className="flex min-h-9 items-end justify-between gap-3">
        {spark ? <div className="w-full opacity-90"><Spark data={spark} /></div> : <span className="a-faint text-xs">{hint}</span>}
      </div>
      {spark && hint && <span className="a-faint -mt-1 text-xs">{hint}</span>}
    </div>
  );
}

function Panel({ title, sub, action, children, className }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("a-card flex flex-col p-5", className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div><h2 className="a-title">{title}</h2>{sub && <p className="a-muted mt-0.5 text-[12.5px]">{sub}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

const Legend = ({ items }: { items: { label: string; color: string; value?: number | string }[] }) => (
  <ul className="flex flex-wrap gap-x-5 gap-y-2">{items.map((i) => (
    <li key={i.label} className="flex items-center gap-2 text-[12.5px]"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} /><span className="a-muted">{i.label}</span>{i.value !== undefined && <b className="num">{i.value}</b>}</li>
  ))}</ul>
);

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ aba?: string; d?: string }> }) {
  const sp = await searchParams;
  if (sp.aba && LEGACY[sp.aba]) redirect(LEGACY[sp.aba]);
  const me = await requireUser(["ADMIN", "STAFF"]);
  const days = [7, 30, 90].includes(Number(sp.d)) ? Number(sp.d) : 30;
  const d: Dash = await dashboard(days);
  const k = d.kpi;
  const hour = brtHour();
  const hello = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const first = (me?.name || "").split(" ")[0];
  const isAdmin = me?.role === "ADMIN";
  const missing = isAdmin ? [
    ["IA", !(await getConfig("OPENAI_API_KEY")) && !(await getConfig("ANTHROPIC_API_KEY"))],
    ["Asaas", !(await getConfig("ASAAS_API_KEY"))],
    ["ConextBot", !(await getConfig("CONEXTBOT_API_KEY"))],
  ].filter(([, m]) => m).map(([n]) => n as string) : [];

  const leadSum = d.kpi.leads.value;
  const interestParts = Object.entries(d.byInterest).map(([key, value], i) => ({ label: interestL[key] ?? key, value, color: ["#3b8cff", "#7db3ff", "#5d6a80", "#3ccf86", "#f2ac40"][i % 5] })).sort((a, b) => b.value - a.value);
  const channels = Object.entries(d.convByChannel).map(([key, value]) => ({ key, label: channelL[key] ?? key, value })).sort((a, b) => b.value - a.value);
  const maxCh = Math.max(...channels.map((c) => c.value), 1);
  const periodTab = (n: number) => (
    <Link key={n} href={`/admin?d=${n}`} className={cx("rounded-[8px] px-3 py-1.5 text-[12.5px] font-bold transition-colors", days === n ? "text-white" : "a-muted hover:text-[var(--text)]")} style={days === n ? { background: "var(--brand)" } : undefined}>{n} dias</Link>
  );

  return (
    <>
      <PageHeader
        title={`${hello}${first ? `, ${first}` : ""}`}
        sub={`Resumo dos últimos ${days} dias, comparado com os ${days} anteriores.`}
        actions={<>
          <div className="a-card-flat flex items-center gap-0.5 p-1" role="tablist" aria-label="Período">{[7, 30, 90].map(periodTab)}</div>
          <Link href="/portaria" className="a-btn">Portaria</Link>
          <Link href="/admin/pipeline?novo=1" className="a-btn a-btn-primary"><Plus size={16} />Novo lead</Link>
        </>}
      />

      {missing.length > 0 && (
        <Link href="/admin/integracoes" className="a-card mb-6 flex items-center justify-between gap-3 px-5 py-3.5 text-[13.5px] transition-colors hover:border-[var(--line-2)]" style={{ borderColor: "rgb(242 172 64 / .35)", background: "rgb(242 172 64 / .06)" }}>
          <span><b style={{ color: "var(--warn)" }}>Falta configurar:</b> <span className="a-muted">{missing.join(", ")}</span></span>
          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--warn)" }}>Abrir integrações <ArrowRight size={15} /></span>
        </Link>
      )}

      {/* indicadores */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Leads novos" value={String(k.leads.value)} delta={k.leads.delta} spark={k.leads.spark} icon={<UserPlus size={17} />} />
        <Tile label="Conversas" value={String(k.conversas.value)} delta={k.conversas.delta} spark={k.conversas.spark} icon={<MessageCircle size={17} />} hint="clientes que escreveram" />
        <Tile label="Títulos ativados" value={String(k.vendas.value)} delta={k.vendas.delta} icon={<CheckCircle2 size={17} />} hint={`taxa de conversão ${k.conversao.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} />
        <Tile label="Recebido" value={brl(k.recebido.value)} delta={k.recebido.delta} spark={k.recebido.spark} icon={<CircleDollarSign size={17} />} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Novos leads por dia" sub="Por canal de origem"
          action={<Legend items={[{ label: "WhatsApp", color: "#3b8cff" }, { label: "Site e chat", color: "#7db3ff" }, { label: "Manual", color: "#4a5873" }]} />}>
          {leadSum === 0 ? <Empty icon={<UserPlus size={20} />} title="Nenhum lead neste período" hint="Eles chegam pelo formulário do site, pelo chat da Pérola e pelo WhatsApp." /> :
            <Bars labels={d.labels} height={220} series={[{ name: "WhatsApp", color: "#3b8cff", values: d.leadSeries.whatsapp }, { name: "Site e chat", color: "#7db3ff", values: d.leadSeries.site }, { name: "Manual", color: "#4a5873", values: d.leadSeries.outros }]} />}
        </Panel>
        <Panel title="Funil do período" sub="Leads criados e até onde chegaram" action={<Link href="/admin/pipeline" className="a-btn a-btn-ghost a-btn-sm">Abrir funil <ArrowRight size={14} /></Link>}>
          {d.funnel[0].value === 0 ? <Empty title="Sem dados" /> : <Funnel steps={d.funnel} />}
          {d.lost > 0 && <p className="a-muted mt-5 border-t pt-3 text-[12.5px]" style={{ borderColor: "var(--line)" }}><b className="num" style={{ color: "var(--bad)" }}>{d.lost}</b> lead{d.lost > 1 ? "s" : ""} perdido{d.lost > 1 ? "s" : ""} no período.</p>}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Receita recebida por dia" sub={`Total no período: ${brl(k.recebido.value)}`}>
          {k.recebido.value === 0 ? <Empty icon={<CircleDollarSign size={20} />} title="Nenhum pagamento recebido neste período" hint="As baixas entram sozinhas pelo Asaas ou manualmente em Cobranças." /> :
            <Bars labels={d.labels} height={210} fmt={(n) => brl(n)} yFmt={(n) => brlShort(n)} series={[{ name: "Recebido", color: "#3b8cff", values: d.revenue }]} />}
        </Panel>
        <Panel title="Lote promocional" sub="Títulos vendidos pelo valor de pré-temporada">
          <div className="flex items-center gap-5">
            <Ring value={d.slots.used} max={d.slots.limit} label={<div><div className="num text-2xl font-extrabold">{d.slots.used}</div><div className="a-faint text-[11px]">de {d.slots.limit}</div></div>} />
            <dl className="grid flex-1 gap-3 text-[13px]">
              <div><dt className="a-faint text-xs">Vagas restantes</dt><dd className="num text-lg font-bold">{d.slots.left}</dd></div>
              <div><dt className="a-faint text-xs">Sócios ativos</dt><dd className="num text-lg font-bold">{k.acesso.titulos} <span className="a-muted text-xs font-medium">({k.acesso.pessoas} pessoas)</span></dd></div>
            </dl>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4" style={{ borderColor: "var(--line)" }}>
            <div><div className="a-faint text-xs">A receber</div><div className="num font-bold">{brl(k.aReceber.value)}</div><div className="a-faint text-xs">{k.aReceber.count} parcela{k.aReceber.count === 1 ? "" : "s"}</div></div>
            <div><div className="a-faint text-xs">Vencido</div><div className="num font-bold" style={{ color: k.vencido.count ? "var(--bad)" : undefined }}>{brl(k.vencido.value)}</div><div className="a-faint text-xs">{k.vencido.count} parcela{k.vencido.count === 1 ? "" : "s"}</div></div>
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Panel title="Tarefas e retornos" action={<Link href="/admin/tarefas" className="a-btn a-btn-ghost a-btn-sm">Ver todas</Link>}>
          {d.tasks.length === 0 ? <Empty icon={<CheckCircle2 size={20} />} title="Nada pendente" hint="Crie retornos dentro de cada lead para não esquecer ninguém." /> : (
            <ul className="-mx-2 grid gap-0.5">{d.tasks.slice(0, 6).map((t) => { const due = dueLabel(t.dueAt); return (
              <li key={t.id}>
                <Link href={t.lead ? `/admin/pipeline?lead=${t.lead.id}` : "/admin/tarefas"} className="flex items-start justify-between gap-3 rounded-[10px] px-2 py-2 hover:bg-[var(--raise)]">
                  <span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold">{t.text}</span><span className="a-faint block truncate text-xs">{t.lead?.name || t.lead?.phone || "Sem lead"}</span></span>
                  <Chip tone={due.late ? "bad" : due.today ? "warn" : undefined}>{due.text}</Chip>
                </Link>
              </li>); })}</ul>
          )}
        </Panel>

        <Panel title="Cobranças vencidas" sub={k.vencido.count ? `${brl(k.vencido.value)} em ${k.vencido.count} parcela${k.vencido.count === 1 ? "" : "s"}` : undefined} action={<Link href="/admin/cobrancas?s=OVERDUE" className="a-btn a-btn-ghost a-btn-sm">Ver todas</Link>}>
          {d.overdue.length === 0 ? <Empty icon={<TrendingUp size={20} />} title="Tudo em dia" hint="Nenhuma parcela vencida no momento." /> : (
            <ul className="-mx-2 grid gap-0.5">{d.overdue.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-[10px] px-2 py-2 hover:bg-[var(--raise)]">
                <span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold">{p.who}</span><span className="a-faint block text-xs">Título {p.title} · venceu {ago(p.dueDate)}</span></span>
                <span className="flex items-center gap-2"><b className="num text-[13.5px]" style={{ color: "var(--bad)" }}>{brl(p.valueCents)}</b>
                  {p.phone && <a href={`https://wa.me/${p.phone}`} target="_blank" rel="noopener" className="a-icon-btn" aria-label={`Cobrar ${p.who} pelo WhatsApp`}><Phone size={15} /></a>}</span>
              </li>))}</ul>
          )}
        </Panel>

        <Panel title="Atividade recente" className="lg:col-span-2 xl:col-span-1">
          {d.events.length === 0 ? <Empty icon={<Sparkles size={20} />} title="Sem atividade ainda" /> : (
            <ol className="relative grid gap-4 pl-5 before:absolute before:left-[5px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-[var(--line-2)]">{d.events.map((e, i) => (
              <li key={i} className="relative">
                <span className="absolute -left-5 top-[5px] h-[11px] w-[11px] rounded-full border-2" style={{ background: "var(--panel)", borderColor: e.kind === "paid" ? "var(--ok)" : e.kind === "lead" ? "var(--brand-hi)" : "var(--faint)" }} />
                {e.href ? <Link href={e.href} className="block text-[13.5px] font-semibold hover:underline">{e.text}</Link> : <span className="block text-[13.5px] font-semibold">{e.text}</span>}
                <span className="a-faint text-xs">{ago(e.at)}</span>
              </li>))}</ol>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="O que os leads procuram" sub="Por interesse declarado ou identificado pela Pérola">
          {leadSum === 0 ? <Empty title="Sem dados no período" /> : (
            <div className="flex flex-wrap items-center gap-8">
              <Donut parts={interestParts} center={<div><div className="num text-2xl font-extrabold">{leadSum}</div><div className="a-faint text-[11px]">leads</div></div>} />
              <ul className="grid flex-1 gap-2.5">{interestParts.map((p) => (
                <li key={p.label} className="flex items-center justify-between gap-4 text-[13.5px]"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />{p.label}</span><span className="num"><b>{p.value}</b> <span className="a-faint text-xs">{Math.round((p.value / leadSum) * 100)}%</span></span></li>))}</ul>
            </div>
          )}
        </Panel>
        <Panel title="Conversas por canal" sub="Clientes que escreveram no período">
          {channels.length === 0 ? <Empty icon={<MessageCircle size={20} />} title="Sem conversas no período" /> : (
            <ul className="grid gap-4">{channels.map((c) => (
              <li key={c.key}><div className="mb-1.5 flex justify-between text-[13.5px]"><span className="font-semibold">{c.label}</span><b className="num">{c.value}</b></div>
                <div className="h-2.5 overflow-hidden rounded-full" style={{ background: "var(--raise)" }}><div className="h-full rounded-full" style={{ width: `${(c.value / maxCh) * 100}%`, background: "linear-gradient(90deg, var(--brand), var(--brand-hi))" }} /></div></li>))}
              <li className="a-faint border-t pt-3 text-xs" style={{ borderColor: "var(--line)" }}>Origem dos leads: {Object.entries(d.bySource).map(([s, n]) => `${sourceL[s] ?? s} ${n}`).join(" · ") || "sem dados"}</li>
            </ul>
          )}
        </Panel>
      </div>
      <p className="a-faint mt-8 flex items-center gap-2 text-xs"><Users size={13} />Os valores comparam o período atual com o anterior de mesma duração.</p>
    </>
  );
}
