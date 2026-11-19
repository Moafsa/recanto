"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Check, Trash2 } from "lucide-react";
import { Chip, Empty, cx } from "../ui";
import { dueLabel } from "@/lib/time";

export type TaskRow = { id: string; text: string; dueAt: string | null; doneAt: string | null; leadId: string | null; leadName: string | null; pool?: boolean };

function brtDay(d: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d); }

export default function Tasks({ open, done }: { open: TaskRow[]; done: TaskRow[] }) {
  const router = useRouter();
  const [text, setText] = useState(""); const [due, setDue] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault(); if (text.trim().length < 2) return; setBusy(true); setErr("");
    const r = await fetch("/api/admin/task", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, dueAt: due || null }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Erro"); setText(""); setDue(""); router.refresh();
  }
  const toggle = async (id: string, doneNow: boolean) => { await fetch("/api/admin/task", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, done: doneNow }) }); router.refresh(); };
  const claim = async (leadId: string) => { const r = await fetch(`/api/admin/lead/${leadId}/claim`, { method: "POST" }); if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error || "Não foi possível pegar este cliente."); } else setErr(""); router.refresh(); };
  const del = async (id: string) => { await fetch(`/api/admin/task?id=${id}`, { method: "DELETE" }); router.refresh(); };

  const now = new Date(), today = brtDay(now);
  type Group = { title: string; tone?: "bad" | "warn"; rows: TaskRow[] };
  const groups: Group[] = [
    { title: "Atrasadas", tone: "bad" as const, rows: open.filter((t) => t.dueAt && new Date(t.dueAt) < now && brtDay(new Date(t.dueAt)) < today) },
    { title: "Hoje", tone: "warn" as const, rows: open.filter((t) => t.dueAt && brtDay(new Date(t.dueAt)) === today) },
    { title: "Próximas", rows: open.filter((t) => t.dueAt && brtDay(new Date(t.dueAt)) > today) },
    { title: "Sem prazo", rows: open.filter((t) => !t.dueAt) },
  ].filter((g) => g.rows.length);

  const Row = ({ t, finished }: { t: TaskRow; finished?: boolean }) => {
    const dl = t.dueAt && !finished ? dueLabel(t.dueAt) : null;
    return (
      <li className={cx("flex items-center gap-3 border-b px-4 py-3 last:border-b-0", finished && "opacity-60")} style={{ borderColor: "var(--line)" }}>
        {finished
          ? <button onClick={() => toggle(t.id, false)} className="grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ background: "var(--ok)", color: "#04170d" }} aria-label={`Reabrir: ${t.text}`}><Check size={12} strokeWidth={3} /></button>
          : <button onClick={() => toggle(t.id, true)} className="h-5 w-5 shrink-0 rounded-full border-2 transition-colors hover:bg-[var(--brand-soft)]" style={{ borderColor: "var(--line-2)" }} aria-label={`Concluir: ${t.text}`} />}
        <div className="min-w-0 flex-1">
          <div className={cx("line-clamp-2 break-words text-[14px] font-semibold", finished && "line-through")}>{t.text}</div>
          {t.leadId && <Link href={`/admin/pipeline?lead=${t.leadId}`} className="a-muted text-xs hover:underline">{t.leadName}</Link>}
        </div>
        {t.pool && !finished && <><span className="shrink-0"><Chip tone="ok" title="Ninguém pegou ainda: concluir, pegar ou responder o cliente faz dele seu">Disponível</Chip></span><button onClick={() => t.leadId && claim(t.leadId)} className="a-btn a-btn-sm shrink-0">Pegar</button></>}
        {dl && <span className="shrink-0"><Chip tone={dl.late ? "bad" : dl.today ? "warn" : undefined}>{dl.text}</Chip></span>}
        {!finished && <button onClick={() => del(t.id)} className="a-icon-btn h-8 w-8" aria-label="Excluir"><Trash2 size={15} /></button>}
      </li>
    );
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-5">
        {err && <p className="text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
        {groups.length === 0 && <div className="a-card"><Empty icon={<CheckCircle2 size={20} />} title="Nenhuma tarefa pendente" hint="Quando você agendar um retorno em um lead, ele aparece aqui." /></div>}
        {groups.map((g) => (
          <section key={g.title}>
            <h2 className="mb-2 flex items-center gap-2 text-[13px] font-bold"><span style={{ color: g.tone === "bad" ? "var(--bad)" : g.tone === "warn" ? "var(--warn)" : undefined }}>{g.title}</span><span className="a-chip num">{g.rows.length}</span></h2>
            <ul className="a-card overflow-hidden">{g.rows.map((t) => <Row key={t.id} t={t} />)}</ul>
          </section>
        ))}
        {done.length > 0 && (
          <section><h2 className="a-muted mb-2 text-[13px] font-bold">Concluídas recentemente</h2><ul className="a-card overflow-hidden">{done.map((t) => <Row key={t.id} t={t} finished />)}</ul></section>
        )}
      </div>
      <form onSubmit={add} className="a-card h-fit p-5 xl:sticky xl:top-20">
        <h2 className="a-title mb-4">Nova tarefa</h2>
        <label className="a-label" htmlFor="t-text">O que fazer</label>
        <input id="t-text" className="a-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: confirmar presença do grupo da igreja" />
        <label className="a-label mt-4" htmlFor="t-due">Prazo (opcional)</label>
        <input id="t-due" type="datetime-local" className="a-input" value={due} onChange={(e) => setDue(e.target.value)} />
        {err && <p className="mt-3 text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
        <button disabled={busy || text.trim().length < 2} className="a-btn a-btn-primary mt-5 w-full">{busy ? "Salvando…" : "Adicionar tarefa"}</button>
        <p className="a-faint mt-3 text-xs">Para ligar a tarefa a um lead, crie-a dentro da ficha do lead no funil.</p>
      </form>
    </div>
  );
}
