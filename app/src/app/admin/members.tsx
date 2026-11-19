"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Phone, Plus, Search, UserRound, X, Users } from "lucide-react";
import { brl } from "@/lib/park";
import { DepAddForm, DepBadge } from "@/components/DepUI";
import { depState, formatCpf } from "@/lib/rules";
import { L, billing, lot as lotL, payKind, payStatus, relation, statusTone, titleStatus } from "@/lib/labels";

export type MPay = { id: string; kind: string; number: number; valueCents: number; due: string; status: string; billingType: string; asaas: boolean; invoiceUrl: string | null };
export type MDep = { id: string; name: string; relation: string; birthDate: string | null; cpf: string | null };
export type MTitle = { id: string; code: string; holderId: string; validUntil: string | null; contract: { version: number; at: string; ip: string | null; ua: string | null; hash: string | null; scrolled: boolean; method: string | null } | null; number: number; holder: string; phone: string; email: string; cpf: string; lot: string; plan: string; status: string; since: string; notes: string; installments: number; payments: MPay[]; deps: MDep[] };

const relOpts: [string, string][] = [["SPOUSE", "Cônjuge"], ["CHILD", "Filho(a) até 21 anos"], ["FATHER", "Pai"], ["MOTHER", "Mãe"], ["IN_LAW", "Sogro(a)"]];
const field = "w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-sm outline-none focus:border-aqua";
const post = (url: string, method: string, body?: object) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json().catch(() => ({})));
const initials = (n: string) => n.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const pill = (s: string, map: Record<string, string>) => <span className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ${statusTone[s] ?? ""}`}>{map[s] ?? s}</span>;

function EraseModal({ t, onClose }: { t: MTitle; onClose: () => void }) {
  const router = useRouter();
  type Pv = { mode: "DELETE" | "ANONYMIZE"; name: string | null; dependents: number; entries: number; received: { count: number; cents: number }; open: { count: number; inAsaas: number }; role: string };
  const [pv, setPv] = useState<Pv | null>(null); const [code, setCode] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { fetch(`/api/admin/members/delete?titleId=${t.id}`).then((r) => r.json()).then(setPv).catch(() => setErr("Não foi possível carregar")); }, [t.id]);
  async function go() {
    setBusy(true); setErr("");
    const r = await post("/api/admin/members/delete", "POST", { titleId: t.id, confirm: code });
    setBusy(false);
    if (!r.ok && !r.mode) return setErr(r.error || "Não foi possível excluir");
    onClose(); router.refresh();
  }
  const anon = pv?.mode === "ANONYMIZE";
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/70 p-4" onClick={onClose}>
      <div className="glass relative my-8 w-full max-w-lg rounded-3xl bg-deep p-7" role="dialog" aria-label="Excluir titular" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute right-5 top-5 text-cream/60" aria-label="Fechar"><X size={18} /></button>
        <h3 className="text-xl font-extrabold text-coral">{anon ? "Anonimizar e cancelar o titular" : "Excluir o titular"}</h3>
        <p className="mt-1 text-sm text-cream/70">{t.holder} · título <b className="font-mono tracking-widest">{t.code}</b></p>
        {!pv && !err && <p className="mt-5 text-sm text-cream/60">Carregando…</p>}
        {pv && (
          <div className="mt-5 space-y-3 text-sm">
            <ul className="space-y-1.5 rounded-2xl border border-coral/40 bg-coral/10 p-4 text-cream/90">
              <li>• Apaga o cadastro, o endereço, as fotos, as conversas e os leads deste titular{pv.dependents ? `, e os ${pv.dependents} dependente(s)` : ""}.</li>
              {pv.entries > 0 && <li>• {anon ? "O histórico de entradas fica, mas sem nomes" : `Apaga as ${pv.entries} entrada(s) registradas na portaria`}.</li>}
              {pv.open.count > 0 && <li>• Cancela {pv.open.count} cobrança(s) em aberto{pv.open.inAsaas ? ` (${pv.open.inAsaas} também no Asaas, para ninguém pagar)` : ""}.</li>}
              {anon
                ? <li>• <b>Já houve pagamento</b> ({pv.received.count} cobrança(s), {(pv.received.cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}): por isso os valores e as datas das cobranças pagas são <b>mantidos</b> para a contabilidade, sem identificar a pessoa. O título fica cancelado.</li>
                : <li>• Como nunca houve pagamento, o titular e o título são <b>apagados por completo</b>.</li>}
              <li>• <b>Não dá para desfazer.</b></li>
            </ul>
            <p className="text-xs text-cream/50">Observação: o cadastro do cliente dentro do próprio Asaas não é apagado por aqui.</p>
            <label className="block text-xs text-cream/70" htmlFor="del-code">Para confirmar, digite o código do título: <b className="font-mono tracking-widest text-cream">{t.code}</b></label>
            <input id="del-code" className={field} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" placeholder={t.code} />
          </div>
        )}
        {err && <p className="mt-3 text-sm text-coral" role="alert">{err}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-full border border-white/20 px-5 py-2 text-sm">Cancelar</button>
          <button onClick={go} disabled={busy || !pv || code.trim().toUpperCase() !== t.code.toUpperCase()} className="rounded-full bg-coral px-5 py-2 text-sm font-bold text-ink disabled:opacity-40">{busy ? "Excluindo…" : anon ? "Anonimizar e cancelar" : "Excluir definitivamente"}</button>
        </div>
      </div>
    </div>
  );
}

function Card({ t, isAdmin }: { t: MTitle; isAdmin: boolean }) {
  const [erasing, setErasing] = useState(false);
  const router = useRouter();
  const [showPay, setShowPay] = useState(false);
  const [msg, setMsg] = useState("");
  const [notes, setNotes] = useState(t.notes);
  const refresh = () => router.refresh();

  const live = t.payments.filter((p) => p.status !== "CANCELLED");
  const paid = live.filter((p) => p.status === "RECEIVED");
  const paidCents = paid.reduce((s, p) => s + p.valueCents, 0), totalCents = live.reduce((s, p) => s + p.valueCents, 0);
  const pct = totalCents ? (paidCents / totalCents) * 100 : 0;
  const late = live.filter((p) => p.status === "OVERDUE").length;

  return (
    <article className={`glass rounded-3xl p-5 sm:p-6 ${t.status === "CANCELLED" ? "opacity-60" : ""}`}>
      {/* cabeçalho: titular + status */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-teal to-aqua font-display text-2xl font-semibold text-ink">{initials(t.holder) || <UserRound />}</div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-aqua">Título {t.code} · lote {L(lotL, t.lot).toLowerCase()}</div>
            <h3 className="font-display text-2xl leading-tight">{t.holder}</h3>
            <div className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-cream/55">
              {t.phone && <a href={`https://wa.me/${t.phone}`} target="_blank" className="flex items-center gap-1 hover:text-aqua"><Phone size={12} />{t.phone}</a>}
              {t.email && <span>{t.email}</span>}{t.cpf && <span>CPF {t.cpf}</span>}
              {t.validUntil && <span className={new Date(t.validUntil) < new Date() ? "text-coral" : (new Date(t.validUntil).getTime() - Date.now()) / 864e5 <= 30 ? "text-sun" : ""}>Vigência até {new Date(t.validUntil).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>}
              <span className={t.contract ? "text-aqua" : "text-sun"}>{t.contract ? `Contrato v${t.contract.version} aceito em ${new Date(t.contract.at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : "Contrato sem aceite"}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={async () => { const r = await post("/api/admin/impersonate", "POST", { userId: t.holderId }); if (r.ok) window.location.href = "/painel"; else window.alert(r.error || "Não foi possível abrir o painel deste sócio"); }} className="rounded-full border border-aqua/40 px-3 py-1.5 text-xs font-semibold text-aqua hover:bg-aqua/10" title="Abre o painel do sócio como ele vê, para suporte ou teste">Ver como sócio</button>
          {isAdmin && <button onClick={() => setErasing(true)} className="rounded-full border border-coral/50 px-3 py-1.5 text-xs font-semibold text-coral hover:bg-coral/10" title="Excluir ou anonimizar este titular">Excluir</button>}
          {pill(t.status, titleStatus)}
          <select value={t.status} onChange={async (e) => { await post("/api/admin/title", "PATCH", { id: t.id, status: e.target.value }); refresh(); }} className="rounded-full border border-white/15 bg-deep px-2.5 py-1.5 text-xs" aria-label="Alterar status">
            {Object.entries(titleStatus).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      </header>

      {/* contrato: registro do aceite e PDF */}
      <details className="mt-4 rounded-2xl border border-white/10 bg-black/20 px-4 py-2.5 text-sm">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          <span>{t.contract ? `Contrato aceito (v${t.contract.version})` : "Contrato ainda não aceito"}</span>
          <a href={`/api/contract/pdf?t=${t.id}`} onClick={(e) => e.stopPropagation()} className="rounded-full border border-aqua/40 px-3 py-1 text-xs font-semibold text-aqua hover:bg-aqua/10">{t.contract ? "Baixar PDF com termo de aceite" : "Baixar PDF (prévia)"}</a>
        </summary>
        {t.contract ? (
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            <div><dt className="text-cream/50">Data e hora</dt><dd className="font-semibold">{new Date(t.contract.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</dd></div>
            <div><dt className="text-cream/50">Endereço IP</dt><dd className="font-semibold">{t.contract.ip ?? "não identificado"}</dd></div>
            <div><dt className="text-cream/50">Leitura até o final</dt><dd className="font-semibold">{t.contract.scrolled ? "Sim" : "Não registrada"} · {t.contract.method === "POPUP" ? "pop-up do primeiro acesso" : "página do contrato"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-cream/50">Navegador</dt><dd className="break-all">{t.contract.ua ?? "-"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-cream/50">Código de verificação (SHA-256)</dt><dd className="break-all font-mono">{t.contract.hash ?? "-"}</dd></div>
          </dl>
        ) : <p className="mt-2 text-xs text-cream/60">O pop-up de aceite aparece quando o titular acessar a Área do Sócio pela primeira vez.</p>}
      </details>

      {/* progresso de pagamento */}
      <div className="mt-5">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="text-cream/70">{t.plan}</span>
          <span><b>{paid.length}</b> de {live.length} pagas · <b className="text-aqua">{brl(paidCents)}</b> de {brl(totalCents)}{late > 0 && <b className="ml-2 text-coral">{late} vencida{late > 1 ? "s" : ""}</b>}</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-teal to-aqua transition-all" style={{ width: `${pct}%` }} /></div>
      </div>

      {/* dependentes vinculados: sempre visíveis */}
      <section className="mt-6 rounded-2xl border border-white/10 bg-black/20 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><Users size={16} className="text-aqua" />Dependentes neste título <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-cream/70">{t.deps.length}</span>{t.deps.some((d) => depState(d).blocked) && <span className="rounded-full bg-coral/25 px-2 py-0.5 text-xs font-bold text-coral">{t.deps.filter((d) => depState(d).blocked).length} bloqueado(s)</span>}</h4>
          <span className="text-[11px] text-cream/40">Filhos(as) têm acesso até 21 anos</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {t.deps.map((d) => {
            const st = depState(d);
            return (
              <div key={d.id} className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${st.blocked ? "border-coral/60 bg-coral/10" : "border-white/10 bg-white/[.06]"}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold ${st.blocked ? "bg-coral/30 text-coral" : "bg-sun/25 text-sun"}`}>{initials(d.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${st.blocked ? "font-semibold text-coral line-through decoration-coral/50" : ""}`}>{d.name}</span>
                  <span className="block text-[11px] text-cream/55">{L(relation, d.relation)}{st.age !== null ? ` · ${st.age} anos` : ""}{d.cpf ? ` · CPF ${formatCpf(d.cpf)}` : ""}</span>
                  <span className="mt-1 block"><DepBadge relation={d.relation} birthDate={d.birthDate} /></span>
                </span>
                <button onClick={async () => { if (!window.confirm(`Remover só o dependente "${d.name}" deste título?`)) return; await post(`/api/dependents?id=${d.id}`, "DELETE"); refresh(); }} className="grid h-8 w-8 place-items-center rounded-full text-cream/40 hover:bg-coral/15 hover:text-coral" aria-label={`Remover ${d.name}`}><X size={15} /></button>
              </div>
            );
          })}
          {!t.deps.length && <p className="text-sm text-cream/45 sm:col-span-2">Nenhum dependente vinculado ainda.</p>}
        </div>
        <DepAddForm titleId={t.id} />
      </section>

      {/* cobranças (recolhível) */}
      <button onClick={() => setShowPay(!showPay)} className="mt-4 flex w-full items-center justify-between rounded-xl px-1 py-1 text-sm font-semibold text-cream/80 hover:text-white">
        Cobranças ({live.length})<ChevronDown size={17} className={`transition ${showPay ? "rotate-180" : ""}`} /></button>
      {showPay && (
        <div className="mt-2 divide-y divide-white/5 rounded-2xl border border-white/10">
          {t.payments.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
              <span><b>{payKind(p.kind, p.number, t.installments)}</b> · {brl(p.valueCents)}<span className="block text-xs text-cream/45">vence em {p.due} · {L(billing, p.billingType)}</span></span>
              <span className="flex items-center gap-2">{pill(p.status, payStatus)}
                {p.invoiceUrl && p.status !== "RECEIVED" && p.status !== "CANCELLED" && <a href={p.invoiceUrl} target="_blank" className="text-xs text-aqua underline">fatura</a>}
                {p.status !== "RECEIVED" && p.status !== "CANCELLED" && <button className="rounded-full bg-aqua px-3 py-1 text-[11px] font-bold text-ink" onClick={async () => { const r = await post("/api/admin/payment", "POST", { id: p.id, action: "RECEIVE" }); setMsg(r.note || ""); refresh(); }}>Dar baixa</button>}
                {p.status !== "RECEIVED" && p.status !== "CANCELLED" && <button className="text-[11px] text-coral" onClick={async () => { const r = await post("/api/admin/payment", "POST", { id: p.id, action: "CANCEL" }); setMsg(r.note || ""); refresh(); }}>Cancelar</button>}
                {(p.status === "RECEIVED" || p.status === "CANCELLED") && <button className="text-[11px] text-cream/50 underline" onClick={async () => { await post("/api/admin/payment", "POST", { id: p.id, action: "REOPEN" }); refresh(); }}>Reabrir</button>}
              </span>
            </div>
          ))}
        </div>
      )}
      {msg && <p className="mt-2 text-xs text-sun">{msg}</p>}
      <div className="mt-4 flex gap-2"><input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observações internas" className={field} />
        {notes !== t.notes && <button onClick={async () => { await post("/api/admin/title", "PATCH", { id: t.id, notes }); refresh(); }} className="rounded-xl border border-aqua/40 px-4 text-xs text-aqua">Salvar</button>}</div>
      {erasing && <EraseModal t={t} onClose={() => setErasing(false)} />}
    </article>
  );
}

export type MStats = { titles: number; active: number; overdue: number; people: number; blocked: number; byStatus: Record<string, number> };

const sorts: [string, string][] = [["recent", "Mais recentes"], ["name", "Nome (A–Z)"], ["validity", "Vigência (vence primeiro)"]];
const dShort = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export default function MembersList({ titles, initialQ = "", initialSt = "ALL", sort = "recent", page = 1, pages = 1, total = 0, pageSize = 20, stats, isAdmin = false }: {
  titles: MTitle[]; initialQ?: string; initialSt?: string; sort?: string; page?: number; pages?: number; total?: number; pageSize?: number; stats: MStats; isAdmin?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initialQ);
  const [open, setOpen] = useState<string | null>(null);
  const first = useRef(true);

  const go = (o: { q?: string; st?: string; sort?: string; page?: number }) => {
    const u = new URLSearchParams();
    const nq = o.q ?? q, nst = o.st ?? initialSt, nso = o.sort ?? sort, np = o.page ?? 1;
    if (nq.trim()) u.set("q", nq.trim());
    if (nst !== "ALL") u.set("st", nst);
    if (nso !== "recent") u.set("sort", nso);
    if (np > 1) u.set("page", String(np));
    setOpen(null);
    router.replace(`/admin/socios${u.size ? `?${u}` : ""}`, { scroll: false });
  };
  // busca no servidor, com pequena espera enquanto digita
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => go({ q }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const filters: [string, string, number][] = [["ALL", "Todos", stats.titles], ...Object.entries(titleStatus).map(([k, v]) => [k, v, stats.byStatus[k] ?? 0] as [string, string, number])];
  const from = total ? (page - 1) * pageSize + 1 : 0, to = Math.min(total, page * pageSize);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[["Títulos", stats.titles], ["Ativos", stats.active], ["Em atraso", stats.overdue], ["Pessoas com acesso", stats.people], ["Dependentes bloqueados", stats.blocked]].map(([l, v]) => (
          <div key={String(l)} className="glass rounded-2xl p-4"><div className="text-[11px] uppercase tracking-widest text-cream/50">{l}</div><div className="font-display text-3xl">{v}</div></div>))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1"><Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-cream/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, telefone, CPF, e-mail, dependente ou código…" className={`${field} pl-10`} aria-label="Buscar sócio" /></div>
        <select value={sort} onChange={(e) => go({ sort: e.target.value })} className="rounded-xl border border-white/15 bg-deep px-3 py-2.5 text-sm" aria-label="Ordenar por">{sorts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <div className="flex flex-wrap gap-1.5">{filters.map(([k, l, n]) => <button key={k} onClick={() => go({ st: k })} className={`rounded-full px-3.5 py-2 text-xs font-semibold ${initialSt === k ? "bg-aqua text-ink" : "border border-white/15 text-cream/70"}`}>{l} <span className="opacity-60">{n}</span></button>)}</div>

      <div className="glass overflow-hidden rounded-2xl">
        <div className="hidden grid-cols-[88px_minmax(0,1.6fr)_120px_minmax(0,1.2fr)_110px_90px_28px] gap-3 border-b border-white/10 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-widest text-cream/45 md:grid">
          <span>Código</span><span>Titular</span><span>Status</span><span>Pagamento</span><span>Vigência</span><span>Contrato</span><span />
        </div>
        {titles.map((t) => {
          const live = t.payments.filter((p) => p.status !== "CANCELLED");
          const paid = live.filter((p) => p.status === "RECEIVED");
          const paidCents = paid.reduce((n, p) => n + p.valueCents, 0), totalCents = live.reduce((n, p) => n + p.valueCents, 0);
          const late = live.filter((p) => p.status === "OVERDUE").length;
          const exp = t.validUntil ? new Date(t.validUntil) : null;
          const expTone = exp ? (exp < new Date() ? "text-coral" : (exp.getTime() - Date.now()) / 864e5 <= 30 ? "text-sun" : "text-cream/70") : "text-cream/40";
          const isOpen = open === t.id;
          return (
            <div key={t.id} className="border-b border-white/5 last:border-0">
              <button onClick={() => setOpen(isOpen ? null : t.id)} aria-expanded={isOpen} className={`grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition hover:bg-white/[.04] md:grid-cols-[88px_minmax(0,1.6fr)_120px_minmax(0,1.2fr)_110px_90px_28px] ${isOpen ? "bg-white/[.05]" : ""} ${t.status === "CANCELLED" ? "opacity-60" : ""}`}>
                <span className="hidden font-mono text-xs font-bold tracking-widest text-aqua md:block">{t.code}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{t.holder}</span>
                  <span className="block truncate text-xs text-cream/50"><span className="font-mono md:hidden">{t.code} · </span>{t.phone || t.email || "sem contato"}{t.deps.length ? ` · ${t.deps.length} dep.` : ""}</span>
                </span>
                <span className="justify-self-end md:justify-self-start">{pill(t.status, titleStatus)}</span>
                <span className="col-span-2 min-w-0 md:col-span-1">
                  <span className="block text-xs text-cream/70"><b>{paid.length}</b>/{live.length} pagas · {brl(paidCents)} de {brl(totalCents)}{late > 0 && <b className="ml-1.5 text-coral">{late} vencida{late > 1 ? "s" : ""}</b>}</span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-gradient-to-r from-teal to-aqua" style={{ width: `${totalCents ? (paidCents / totalCents) * 100 : 0}%` }} /></span>
                </span>
                <span className={`hidden text-xs md:block ${expTone}`}>{exp ? dShort(t.validUntil!) : "—"}</span>
                <span className={`hidden text-xs font-semibold md:block ${t.contract ? "text-aqua" : "text-sun"}`}>{t.contract ? "Aceito" : "Pendente"}</span>
                <ChevronDown size={17} className={`hidden text-cream/50 transition md:block ${isOpen ? "rotate-180" : ""}`} />
              </button>
              {isOpen && <div className="border-t border-white/10 bg-black/20 p-3 sm:p-4"><Card t={t} isAdmin={isAdmin} /></div>}
            </div>
          );
        })}
        {!titles.length && <p className="py-10 text-center text-cream/50">{stats.titles ? "Nenhum resultado para a busca ou filtro." : "Nenhum sócio ainda. Use “Novo sócio” ou converta um lead."}</p>}
      </div>

      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-cream/60">
          <span>{from}–{to} de {total}</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => go({ page: page - 1 })} className="rounded-full border border-white/15 px-4 py-1.5 text-xs font-semibold disabled:opacity-30">Anterior</button>
            <span className="text-xs">Página {page} de {pages}</span>
            <button disabled={page >= pages} onClick={() => go({ page: page + 1 })} className="rounded-full border border-white/15 px-4 py-1.5 text-xs font-semibold disabled:opacity-30">Próxima</button>
          </div>
        </div>
      )}
    </div>
  );
}
