"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Check, Info, MessageSquare, Pencil, Phone, StickyNote, Trash2, X } from "lucide-react";
import { Avatar, Chip, cx } from "../ui";
import { NewMember } from "../forms";
import { interest as interestL, leadStatus, source as sourceL } from "@/lib/labels";
import { formatPhone } from "@/lib/phone";
import { ago, dueLabel } from "@/lib/time";
import { splitEpisodes } from "@/lib/episodes";
import MsgBody from "../msg-body";
import type { LeadCard, Staff, Stage } from "./kanban";

type Detail = {
  lead: { pool?: boolean; id: string; name: string | null; phone: string | null; email: string | null; source: string; status: Stage; interest: string | null; valueCents: number | null; value: number; lostReason: string | null; temperature?: string | null; ownerId: string | null; createdAt: string; notes: string | null };
  activities: { id: string; kind: string; text: string; at: string; by: string | null }[];
  tasks: { id: string; text: string; dueAt: string | null; doneAt: string | null }[];
  chat: { id: string; channel: string; takeover: boolean; messages: { role: string; content: string; at: string; media?: { id: string; kind: string } | null }[] } | null;
  member: { name: string | null; number?: string; status?: string } | null;
};

/** Data/hora no fuso de Brasília no formato do <input type="datetime-local">. */
function brtLocal(d: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).replace(" ", "T");
}
const centsToInput = (c: number | null) => (c === null ? "" : (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const inputToCents = (s: string) => { const t = s.trim(); if (!t) return null; const n = Math.round(parseFloat(t.replace(/\./g, "").replace(",", ".")) * 100); return Number.isFinite(n) ? n : undefined; };
const KIND_ICON: Record<string, React.ReactNode> = { NOTE: <StickyNote size={14} />, STATUS: <ArrowRightLeft size={14} />, EDIT: <Pencil size={14} />, SYSTEM: <Info size={14} /> };
const QUICK: [string, () => Date][] = [
  ["Hoje 18h", () => { const d = new Date(); const s = brtLocal(d).slice(0, 10) + "T18:00"; return new Date(s + ":00-03:00"); }],
  ["Amanhã 10h", () => new Date(new Date(brtLocal(new Date(Date.now() + 86400000)).slice(0, 10) + "T10:00:00-03:00"))],
  ["Em 3 dias", () => new Date(new Date(brtLocal(new Date(Date.now() + 3 * 86400000)).slice(0, 10) + "T10:00:00-03:00"))],
];

async function call(url: string, method: string, body?: object) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, ...d } as { ok: boolean; error?: string };
}

export default function LeadDrawer({ id, staff, meId, onClose, onChanged, onMove, onRefresh }: { id: string; staff: Staff[]; meId: string; onClose: () => void; onChanged: (p: Partial<LeadCard>) => void; onMove: (s: Stage) => void; onRefresh: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"resumo" | "historico" | "conversa">("resumo");
  const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const [taskText, setTaskText] = useState(""); const [taskDue, setTaskDue] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", value: "" });

  const load = useCallback(async () => {
    const r = await fetch(`/api/admin/lead/${id}`).catch(() => null);
    if (!r || !r.ok) { setErr("Não foi possível carregar este lead."); return; }
    const x: Detail = await r.json(); setD(x);
    setF({ name: x.lead.name ?? "", phone: x.lead.phone ?? "", email: x.lead.email ?? "", value: centsToInput(x.lead.valueCents) });
  }, [id]);
  useEffect(() => { setD(null); setErr(""); setTab("resumo"); void load(); }, [load]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  async function save(p: Record<string, unknown>, local?: Partial<LeadCard>) {
    const r = await call("/api/admin/lead", "PATCH", { id, ...p });
    if (!r.ok) { setErr(r.error || "Erro ao salvar"); return false; }
    setErr(""); if (local) onChanged(local); void load(); return true;
  }
  const L = d?.lead;
  const label = L?.name || (L?.phone ? formatPhone(L.phone) : "Sem nome");

  async function addNote() {
    if (!note.trim()) return; setBusy(true);
    const r = await call(`/api/admin/lead/${id}/note`, "POST", { text: note }); setBusy(false);
    if (r.ok) { setNote(""); void load(); } else setErr(r.error || "Erro");
  }
  async function addTask() {
    if (taskText.trim().length < 2) return; setBusy(true);
    const r = await call("/api/admin/task", "POST", { text: taskText, dueAt: taskDue || null, leadId: id }); setBusy(false);
    if (r.ok) { setTaskText(""); setTaskDue(""); void load(); onRefresh(); } else setErr(r.error || "Erro");
  }
  const toggleTask = async (tid: string, done: boolean) => { await call("/api/admin/task", "PATCH", { id: tid, done }); void load(); onRefresh(); };
  const delTask = async (tid: string) => { await call(`/api/admin/task?id=${tid}`, "DELETE"); void load(); onRefresh(); };

  const open = d?.tasks.filter((t) => !t.doneAt) ?? [], done = d?.tasks.filter((t) => t.doneAt) ?? [];

  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Ficha do lead">
      <div className="absolute inset-0 bg-black/55" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col border-l shadow-2xl" style={{ background: "var(--panel)", borderColor: "var(--line-2)" }}>
        <header className="border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <div className="flex items-start gap-3">
            <Avatar name={label} size={44} />
            <div className="min-w-0 flex-1">
              {L ? <input aria-label="Nome do lead" className="w-full truncate rounded-[8px] bg-transparent px-1 py-0.5 text-[18px] font-extrabold tracking-tight outline-none hover:bg-[var(--raise)] focus:bg-[var(--raise)]" value={f.name} placeholder="Sem nome" onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={() => f.name !== (L.name ?? "") && void save({ name: f.name }, { name: f.name || null })} /> : <div className="a-skel h-6 w-48" />}
              <div className="a-muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[12.5px]">
                {L && <span>{sourceL[L.source] ?? L.source} · criado {ago(L.createdAt)}</span>}
                {L?.temperature && <Chip tone={L.temperature === "HOT" ? "bad" : L.temperature === "WARM" ? "warn" : undefined}>{L.temperature === "HOT" ? "🔥 Quente" : L.temperature === "WARM" ? "Morno" : "Frio"}</Chip>}
                {d?.member && <Chip tone="ok">Sócio{d.member.number ? ` ${d.member.number}` : ""}</Chip>}
              </div>
            </div>
            <button onClick={onClose} className="a-icon-btn" aria-label="Fechar"><X size={19} /></button>
          </div>
          {L && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <select aria-label="Etapa do funil" className="a-input h-9 w-auto font-semibold" value={L.status} onChange={(e) => onMove(e.target.value as Stage)}>
                {Object.entries(leadStatus).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {L.phone && <a className="a-btn a-btn-sm" href={`https://wa.me/${L.phone}`} target="_blank" rel="noopener"><Phone size={14} />WhatsApp</a>}
              {d?.chat && <Link className="a-btn a-btn-sm" href={`/admin/inbox?c=${d.chat.id}`}><MessageSquare size={14} />Abrir conversa</Link>}
              {L.status !== "WON" && !d?.member && <NewMember lead={{ id: L.id, name: L.name, phone: L.phone, email: L.email }} label="Virar sócio" />}
            </div>
          )}
          {L?.status === "LOST" && L.lostReason && <p className="mt-3 rounded-[10px] px-3 py-2 text-[12.5px]" style={{ background: "rgb(242 100 92 / .08)", color: "var(--bad)" }}>Perdido: {L.lostReason}</p>}
        </header>

        <nav className="flex gap-1 border-b px-4" style={{ borderColor: "var(--line)" }} role="tablist">
          {([["resumo", "Resumo"], ["historico", "Histórico"], ["conversa", "Conversa"]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("-mb-px h-11 border-b-2 px-3 text-[13px] font-bold transition-colors", tab === k ? "border-[var(--brand-hi)] text-[var(--text)]" : "a-muted border-transparent hover:text-[var(--text)]")}>{l}{k === "historico" && d ? <span className="a-faint ml-1.5 font-semibold">{d.activities.length}</span> : null}</button>
          ))}
        </nav>

        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-5">
          {L?.pool && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] px-3 py-3 text-[13px]" style={{ background: "var(--brand-soft)" }}>
              <span>Este cliente está <b>disponível para todos os vendedores</b>. Ao pegar, ele passa a ser seu (e some para os outros).</span>
              <button className="a-btn a-btn-primary a-btn-sm" disabled={busy} onClick={async () => { setBusy(true); const r = await call(`/api/admin/lead/${id}/claim`, "POST"); setBusy(false); if (r.ok) { setErr(""); onChanged({ pool: false }); void load(); onRefresh(); } else setErr(r.error || "Erro"); }}>Pegar este cliente</button>
            </div>)}
          {err && <p className="mb-4 rounded-[10px] px-3 py-2 text-[13px]" style={{ background: "rgb(242 100 92 / .1)", color: "var(--bad)" }} role="alert">{err}</p>}
          {!d && !err && <div className="grid gap-3"><div className="a-skel h-10" /><div className="a-skel h-10" /><div className="a-skel h-24" /></div>}

          {d && L && tab === "resumo" && (
            <div className="grid gap-7">
              <section aria-label="Dados">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><label className="a-label" htmlFor="d-ph">WhatsApp</label><input id="d-ph" className="a-input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} onBlur={() => f.phone !== (L.phone ?? "") && void save({ phone: f.phone }, { phone: f.phone.replace(/\D/g, "") || null })} /></div>
                  <div><label className="a-label" htmlFor="d-em">E-mail</label><input id="d-em" type="email" className="a-input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} onBlur={() => f.email !== (L.email ?? "") && void save({ email: f.email }, { email: f.email || null })} /></div>
                  <div><label className="a-label" htmlFor="d-in">Interesse</label>
                    <select id="d-in" className="a-input" value={L.interest ?? ""} onChange={(e) => void save({ interest: e.target.value || null }, { interest: e.target.value || null })}><option value="">Não definido</option>{Object.entries(interestL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label className="a-label" htmlFor="d-va">Valor estimado (R$)</label>
                    <input id="d-va" className="a-input" inputMode="decimal" value={f.value} placeholder={L.interest === "TITULO" ? "Padrão: título promocional" : "Sem valor"}
                      onChange={(e) => setF({ ...f, value: e.target.value })} onBlur={() => { const c = inputToCents(f.value); if (c === undefined) return setErr("Valor inválido"); if (c !== L.valueCents) void save({ valueCents: c }, { valueCents: c }); }} /></div>
                  <div className="sm:col-span-2"><label className="a-label" htmlFor="d-ow">Responsável</label>
                    <select id="d-ow" className="a-input" value={L.ownerId ?? ""} onChange={(e) => void save({ ownerId: e.target.value || null }, { ownerId: e.target.value || null, ownerName: staff.find((s) => s.id === e.target.value)?.name ?? null })}><option value="">Sem responsável</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === meId ? " (você)" : ""}</option>)}</select></div>
                </div>
              </section>

              <section aria-label="Tarefas">
                <h3 className="a-title mb-3 text-[14px]">Tarefas e retornos</h3>
                {open.length === 0 && done.length === 0 && <p className="a-muted mb-3 text-[13px]">Nenhuma tarefa. Crie um retorno para não esquecer este lead.</p>}
                <ul className="grid gap-1.5">
                  {open.map((t) => { const due = t.dueAt ? dueLabel(t.dueAt) : null; return (
                    <li key={t.id} className="a-card-flat flex items-center gap-3 px-3 py-2.5">
                      <button onClick={() => toggleTask(t.id, true)} className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition-colors hover:bg-[var(--brand-soft)]" style={{ borderColor: "var(--line-2)" }} aria-label={`Concluir: ${t.text}`} />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{t.text}</span>
                      {due && <Chip tone={due.late ? "bad" : due.today ? "warn" : undefined}>{due.text}</Chip>}
                      <button onClick={() => delTask(t.id)} className="a-icon-btn h-7 w-7" aria-label="Excluir tarefa"><Trash2 size={14} /></button>
                    </li>); })}
                  {done.slice(0, 3).map((t) => (
                    <li key={t.id} className="flex items-center gap-3 px-3 py-1.5 opacity-60">
                      <button onClick={() => toggleTask(t.id, false)} className="grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ background: "var(--ok)", color: "#04170d" }} aria-label={`Reabrir: ${t.text}`}><Check size={12} strokeWidth={3} /></button>
                      <span className="flex-1 truncate text-[13px] line-through">{t.text}</span>
                    </li>))}
                </ul>
                <div className="mt-3 grid gap-2">
                  <input className="a-input" placeholder="Ex.: ligar para falar do parcelamento" value={taskText} onChange={(e) => setTaskText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addTask()} aria-label="Nova tarefa" />
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="datetime-local" className="a-input w-auto" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} aria-label="Prazo" />
                    {QUICK.map(([l, fn]) => <button key={l} type="button" className="a-chip cursor-pointer hover:border-[var(--line-2)]" onClick={() => setTaskDue(brtLocal(fn()))}>{l}</button>)}
                    <button className="a-btn a-btn-primary a-btn-sm ml-auto" disabled={busy || taskText.trim().length < 2} onClick={addTask}>Adicionar</button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {d && tab === "historico" && (
            <div>
              <label className="a-label" htmlFor="d-note">Nova anotação</label>
              <textarea id="d-note" className="a-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="O que foi combinado? Ex.: quer pagar em 6x, volta a ligar sexta." />
              <div className="mt-2 flex justify-end"><button className="a-btn a-btn-primary a-btn-sm" disabled={busy || !note.trim()} onClick={addNote}>Salvar anotação</button></div>
              <ol className="relative mt-6 grid gap-5 pl-7 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-[var(--line-2)]">
                {d.activities.map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-7 top-0 grid h-[23px] w-[23px] place-items-center rounded-full border" style={{ background: "var(--panel)", borderColor: "var(--line-2)", color: a.kind === "NOTE" ? "var(--brand-text)" : "var(--faint)" }}>{KIND_ICON[a.kind] ?? <Info size={14} />}</span>
                    <p className={cx("whitespace-pre-wrap text-[13.5px] leading-snug", a.kind === "NOTE" ? "font-semibold" : "a-muted")}>{a.text}</p>
                    <span className="a-faint text-xs">{ago(a.at)}{a.by ? ` · ${a.by.split(" ")[0]}` : a.kind === "SYSTEM" ? "" : ""}</span>
                  </li>))}
                {d.activities.length === 0 && <li className="a-muted text-[13px]">Nada registrado ainda.</li>}
              </ol>
            </div>
          )}

          {d && tab === "conversa" && (
            d.chat ? (
              <div>
                <div className="mb-4 flex items-center justify-between"><span className="a-muted text-[13px]">Últimas mensagens{d.chat.takeover ? " · atendimento humano" : " · atendimento da Pérola"}</span><Link className="a-btn a-btn-sm" href={`/admin/inbox?c=${d.chat.id}`}>Abrir na caixa de entrada</Link></div>
                <div className="grid gap-2">{splitEpisodes(d.chat.messages).map((ep, n) => (
                  <div key={n} className="grid gap-2">
                    {n > 0 && <div className="a-faint my-2 text-center text-[11.5px] font-semibold">Novo atendimento · {new Date(ep[0].at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div>}
                    {ep.map((m, i) => (
                      <div key={i} className={cx("max-w-[88%] whitespace-pre-wrap rounded-[14px] px-3.5 py-2 text-[13.5px] leading-snug", m.role === "user" ? "justify-self-start" : "justify-self-end")}
                        style={m.role === "user" ? { background: "var(--raise)" } : { background: "var(--brand-soft)", border: "1px solid rgb(47 125 240 / .25)" }}><MsgBody content={m.content} media={m.media} /></div>))}
                  </div>))}</div>
              </div>
            ) : <p className="a-muted text-[13px]">Este lead ainda não conversou com a Pérola.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
