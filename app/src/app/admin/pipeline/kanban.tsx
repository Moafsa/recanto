"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bot, Clock, Columns3, GripVertical, List, Plus, Search, UserRound, X } from "lucide-react";
import { Avatar, Chip, Empty, cx } from "../ui";
import { interest as interestL, leadStatus, source as sourceL } from "@/lib/labels";
import { formatPhone } from "@/lib/phone";
import { ago, dueLabel } from "@/lib/time";
import LeadDrawer from "./lead-drawer";

export type Stage = "NEW" | "CONTACTED" | "NEGOTIATING" | "WON" | "LOST";
export type LeadCard = {
  id: string; name: string | null; phone: string | null; email: string | null; source: string; interest: string | null; status: Stage;
  value: number; valueCents: number | null; createdAt: string; lastAt: string; snippet: string | null; lastRole: string | null;
  taskDue: string | null; taskText: string | null; pool?: boolean; ownerId: string | null; ownerName: string | null; chatId: string | null; takeover: boolean; lostReason: string | null;
};
export type Staff = { id: string; name: string };

const STAGES: { key: Stage; dot: string; hint: string }[] = [
  { key: "NEW", dot: "#66738a", hint: "Chegaram agora" },
  { key: "CONTACTED", dot: "#7db3ff", hint: "Já houve contato" },
  { key: "NEGOTIATING", dot: "#3b8cff", hint: "Conversa em andamento" },
  { key: "WON", dot: "#3ccf86", hint: "Viraram sócios ou clientes" },
  { key: "LOST", dot: "#f2645c", hint: "Não vão seguir" },
];
const LOST_REASONS = ["Sem resposta", "Achou caro", "Foi para outro lugar", "Sem interesse", "Contato inválido ou spam", "Outro motivo"];
const brl0 = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const nameOf = (l: LeadCard) => l.name || (l.phone ? formatPhone(l.phone) : "Sem nome");

function Card({ l, onOpen, dragging, onDragStart, onDragEnd }: { l: LeadCard; onOpen: () => void; dragging: boolean; onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void }) {
  const due = l.taskDue ? dueLabel(l.taskDue) : null;
  return (
    <div draggable onDragStart={onDragStart} onDragEnd={onDragEnd}
      className={cx("a-card-flat group relative cursor-grab p-3 transition-[border-color,opacity,transform] hover:border-[var(--line-2)] active:cursor-grabbing", dragging && "opacity-40")}>
      <button onClick={onOpen} className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-hi)] rounded-[10px]" aria-label={`Abrir ${nameOf(l)}`}>
        <div className="flex items-start gap-2.5">
          <Avatar name={nameOf(l)} size={32} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-bold leading-tight">{nameOf(l)}</div>
            <div className="a-faint truncate text-xs">{l.phone && l.name ? formatPhone(l.phone) : sourceL[l.source] ?? l.source}</div>
          </div>
          <GripVertical size={15} className="a-faint opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
        </div>
        {l.snippet && (
          <p className="a-muted mt-2.5 line-clamp-2 text-[12.5px] leading-snug">
            <span className="a-faint">{l.lastRole === "user" ? "Cliente: " : "Pérola: "}</span>{l.snippet}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {l.interest && <Chip tone="brand">{interestL[l.interest] ?? l.interest}</Chip>}
          {l.value > 0 && <span className="num text-xs font-bold">{brl0(l.value)}</span>}
          {l.takeover && <Chip tone="warn" title="Um humano assumiu esta conversa"><UserRound size={11} />Humano</Chip>}
          {l.pool && <Chip tone="ok" title="Ninguém pegou ainda: responda ou anote para ficar com este cliente">Disponível</Chip>}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="a-faint inline-flex items-center gap-1"><Clock size={12} />{ago(l.lastAt)}</span>
          {due ? <Chip tone={due.late ? "bad" : due.today ? "warn" : undefined} title={l.taskText ?? undefined}>{due.text}</Chip> : l.ownerName ? <span className="a-faint truncate">{l.ownerName.split(" ")[0]}</span> : null}
        </div>
      </button>
    </div>
  );
}

function LostModal({ lead, onCancel, onConfirm }: { lead: LeadCard; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [r, setR] = useState(LOST_REASONS[0]);
  const [extra, setExtra] = useState("");
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4" onMouseDown={onCancel}>
      <div className="a-card w-full max-w-md p-6 shadow-2xl" role="dialog" aria-label="Motivo da perda" onMouseDown={(e) => e.stopPropagation()}>
        <h3 className="a-title text-base">Marcar como perdido</h3>
        <p className="a-muted mt-1 text-[13px]">{nameOf(lead)}. O motivo ajuda a entender o que está travando as vendas.</p>
        <label className="a-label mt-5" htmlFor="lost-r">Motivo</label>
        <select id="lost-r" className="a-input" value={r} onChange={(e) => setR(e.target.value)}>{LOST_REASONS.map((x) => <option key={x}>{x}</option>)}</select>
        <label className="a-label mt-4" htmlFor="lost-e">Detalhe (opcional)</label>
        <input id="lost-e" className="a-input" value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={200} />
        <div className="mt-6 flex justify-end gap-2"><button className="a-btn" onClick={onCancel}>Cancelar</button><button className="a-btn a-btn-primary" onClick={() => onConfirm(extra.trim() ? `${r}: ${extra.trim()}` : r)}>Confirmar</button></div>
      </div>
    </div>
  );
}

function NewLeadModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", interest: "TITULO", value: "", notes: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const cents = f.value.trim() ? Math.round(parseFloat(f.value.replace(/\./g, "").replace(",", ".")) * 100) : undefined;
    const r = await fetch("/api/admin/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: f.name || undefined, phone: f.phone || undefined, email: f.email || undefined, interest: f.interest, valueCents: Number.isFinite(cents) ? cents : undefined, notes: f.notes || undefined }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível salvar");
    onCreated(d.id);
  }
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/60 p-4" onMouseDown={onClose}>
      <form onSubmit={submit} className="a-card my-8 w-full max-w-lg p-6 shadow-2xl" role="dialog" aria-label="Novo lead" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between"><h3 className="a-title text-base">Novo lead</h3><button type="button" onClick={onClose} className="a-icon-btn" aria-label="Fechar"><X size={18} /></button></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="a-label" htmlFor="nl-n">Nome</label><input id="nl-n" className="a-input" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></div>
          <div><label className="a-label" htmlFor="nl-p">WhatsApp com DDD</label><input id="nl-p" className="a-input" value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" placeholder="(54) 99999-9999" /></div>
          <div><label className="a-label" htmlFor="nl-e">E-mail</label><input id="nl-e" type="email" className="a-input" value={f.email} onChange={(e) => set("email", e.target.value)} /></div>
          <div><label className="a-label" htmlFor="nl-i">Interesse</label><select id="nl-i" className="a-input" value={f.interest} onChange={(e) => set("interest", e.target.value)}>{Object.entries(interestL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="sm:col-span-2"><label className="a-label" htmlFor="nl-v">Valor estimado (opcional)</label><input id="nl-v" className="a-input" value={f.value} onChange={(e) => set("value", e.target.value)} inputMode="decimal" placeholder="Vazio = valor do título promocional" /></div>
          <div className="sm:col-span-2"><label className="a-label" htmlFor="nl-o">Observação</label><textarea id="nl-o" className="a-input" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></div>
        </div>
        <p className="a-faint mt-3 text-xs">Informe pelo menos o nome ou o telefone. Se o telefone já existir, abrimos o lead que já está cadastrado.</p>
        {err && <p className="mt-3 text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
        <div className="mt-6 flex justify-end gap-2"><button type="button" className="a-btn" onClick={onClose}>Cancelar</button><button disabled={busy} className="a-btn a-btn-primary">{busy ? "Salvando…" : "Criar lead"}</button></div>
      </form>
    </div>
  );
}

type SortKey = "name" | "value" | "createdAt" | "lastAt";

export default function Kanban({ initial, staff, meId }: { initial: LeadCard[]; staff: Staff[]; meId: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [leads, setLeads] = useState(initial);
  const [view, setView] = useState<"board" | "list">("board");
  const [q, setQ] = useState(""); const [fi, setFi] = useState(""); const [fs, setFs] = useState(""); const [fo, setFo] = useState("");
  const [dragId, setDragId] = useState<string | null>(null); const [over, setOver] = useState<Stage | null>(null);
  const [openId, setOpenId] = useState<string | null>(sp.get("lead"));
  const [creating, setCreating] = useState(sp.get("novo") === "1");
  const [lost, setLost] = useState<{ lead: LeadCard } | null>(null);
  const [toast, setToast] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "lastAt", dir: -1 });
  const busyRef = useRef(false);

  useEffect(() => { setView((localStorage.getItem("crm:view") as "board" | "list") || "board"); }, []);
  useEffect(() => { if (!busyRef.current) setLeads(initial); }, [initial]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible" && !dragId && !openId) router.refresh(); }, 45000); return () => clearInterval(t); }, [router, dragId, openId]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 3500); return () => clearTimeout(t); } }, [toast]);

  const url = useCallback((id: string | null, novo = false) => { const p = new URLSearchParams(); if (id) p.set("lead", id); if (novo) p.set("novo", "1"); const qs = p.toString(); router.replace(`/admin/pipeline${qs ? `?${qs}` : ""}`, { scroll: false }); }, [router]);
  const open = (id: string | null) => { setOpenId(id); url(id); };
  const setViewP = (v: "board" | "list") => { setView(v); try { localStorage.setItem("crm:view", v); } catch { /* ignora */ } };

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase(), td = t.replace(/\D/g, "");
    return leads.filter((l) => (!fi || l.interest === fi) && (!fs || l.source === fs) && (!fo || (fo === "none" ? !l.ownerId : l.ownerId === fo)) &&
      (!t || (l.name ?? "").toLowerCase().includes(t) || (l.email ?? "").toLowerCase().includes(t) || (td.length >= 3 && (l.phone ?? "").includes(td))));
  }, [leads, q, fi, fs, fo]);

  async function move(id: string, status: Stage, reason?: string) {
    const prev = leads.find((l) => l.id === id); if (!prev || prev.status === status) return;
    busyRef.current = true;
    setLeads((all) => all.map((l) => (l.id === id ? { ...l, status, lostReason: status === "LOST" ? reason ?? null : null, lastAt: new Date().toISOString() } : l)));
    const r = await fetch("/api/admin/lead", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status, lostReason: reason }) });
    busyRef.current = false;
    if (!r.ok) { setLeads((all) => all.map((l) => (l.id === id ? prev : l))); const d = await r.json().catch(() => ({})); setToast(d.error || "Não foi possível mover o lead"); }
    else router.refresh();
  }
  const requestMove = (id: string, status: Stage) => { const l = leads.find((x) => x.id === id); if (!l || l.status === status) return; if (status === "LOST") setLost({ lead: l }); else void move(id, status); };
  const patchLocal = (id: string, p: Partial<LeadCard>) => setLeads((all) => all.map((l) => (l.id === id ? { ...l, ...p } : l)));

  const listRows = useMemo(() => [...filtered].sort((a, b) => {
    const va = sort.k === "name" ? nameOf(a).toLowerCase() : sort.k === "value" ? a.value : a[sort.k], vb = sort.k === "name" ? nameOf(b).toLowerCase() : sort.k === "value" ? b.value : b[sort.k];
    return (va > vb ? 1 : va < vb ? -1 : 0) * sort.dir;
  }), [filtered, sort]);
  const th = (k: SortKey, label: string) => (
    <th className="a-th" aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button className="inline-flex items-center gap-1 font-bold" onClick={() => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: k === "name" ? 1 : -1 }))}>{label}{sort.k === k && <span aria-hidden>{sort.dir === 1 ? "↑" : "↓"}</span>}</button>
    </th>
  );

  const openTotal = filtered.filter((l) => l.status !== "WON" && l.status !== "LOST").reduce((s, l) => s + l.value, 0);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold leading-tight tracking-tight sm:text-2xl">Funil de vendas</h1>
          <p className="a-muted mt-1 text-[13.5px]">{filtered.length} lead{filtered.length === 1 ? "" : "s"}{openTotal > 0 && <> · <b className="num" style={{ color: "var(--text)" }}>{brl0(openTotal)}</b> em negociação</>}. Arraste os cartões entre as etapas.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="a-card-flat flex p-1" role="group" aria-label="Modo de exibição">
            <button onClick={() => setViewP("board")} aria-pressed={view === "board"} className={cx("a-btn a-btn-sm border-0", view === "board" ? "a-btn-primary" : "a-btn-ghost")}><Columns3 size={15} />Quadro</button>
            <button onClick={() => setViewP("list")} aria-pressed={view === "list"} className={cx("a-btn a-btn-sm border-0", view === "list" ? "a-btn-primary" : "a-btn-ghost")}><List size={15} />Lista</button>
          </div>
          <button className="a-btn a-btn-primary" onClick={() => { setCreating(true); url(null, true); }}><Plus size={16} />Novo lead</button>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm"><Search size={15} className="a-faint absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, telefone ou e-mail" className="a-input pl-9" aria-label="Buscar leads" /></div>
        <select className="a-input w-auto" value={fi} onChange={(e) => setFi(e.target.value)} aria-label="Filtrar por interesse"><option value="">Todos os interesses</option>{Object.entries(interestL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="a-input w-auto" value={fs} onChange={(e) => setFs(e.target.value)} aria-label="Filtrar por origem"><option value="">Todas as origens</option>{Object.entries(sourceL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="a-input w-auto" value={fo} onChange={(e) => setFo(e.target.value)} aria-label="Filtrar por responsável"><option value="">Todos os responsáveis</option><option value="none">Sem responsável</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {(q || fi || fs || fo) && <button className="a-btn a-btn-ghost" onClick={() => { setQ(""); setFi(""); setFs(""); setFo(""); }}>Limpar filtros</button>}
      </div>

      {view === "board" ? (
        <div className="scroll-thin -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0" style={{ minHeight: "60vh" }}>
          {STAGES.map((s) => {
            const col = filtered.filter((l) => l.status === s.key);
            const sum = col.reduce((t, l) => t + l.value, 0);
            return (
              <section key={s.key} aria-label={leadStatus[s.key]}
                onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(s.key); } }} onDragLeave={() => setOver((o) => (o === s.key ? null : o))}
                onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || dragId; setOver(null); setDragId(null); if (id) requestMove(id, s.key); }}
                className={cx("flex w-[84vw] shrink-0 snap-start flex-col rounded-[16px] border sm:w-[300px] lg:min-w-[250px] lg:flex-1 lg:basis-0", over === s.key ? "border-[var(--brand-hi)]" : "border-[var(--line)]")}
                style={{ background: over === s.key ? "var(--brand-soft)" : "var(--panel)", transition: "background .15s, border-color .15s" }}>
                <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
                  <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.dot }} /><h2 className="text-[13px] font-bold">{leadStatus[s.key]}</h2><span className="a-chip num">{col.length}</span></div>
                  {sum > 0 && <span className="num a-muted text-xs font-semibold">{brl0(sum)}</span>}
                </header>
                <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-3 pt-1" style={{ maxHeight: "calc(100dvh - 330px)", minHeight: 120 }}>
                  {col.map((l) => (
                    <Card key={l.id} l={l} dragging={dragId === l.id} onOpen={() => open(l.id)}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", l.id); e.dataTransfer.effectAllowed = "move"; setDragId(l.id); }} onDragEnd={() => { setDragId(null); setOver(null); }} />
                  ))}
                  {col.length === 0 && <div className="a-faint grid flex-1 place-items-center rounded-[12px] border border-dashed px-3 py-8 text-center text-xs" style={{ borderColor: "var(--line-2)" }}>{s.hint}</div>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="a-card overflow-hidden">
          {listRows.length === 0 ? <Empty icon={<Search size={20} />} title="Nenhum lead encontrado" hint="Ajuste os filtros ou crie um novo lead." /> : (
            <div className="scroll-thin max-h-[72vh] overflow-auto">
              <table className="w-full min-w-[900px]">
                <thead><tr>{th("name", "Lead")}<th className="a-th">Interesse</th><th className="a-th">Origem</th><th className="a-th">Etapa</th>{th("value", "Valor")}{th("createdAt", "Criado")}{th("lastAt", "Atividade")}<th className="a-th">Responsável</th></tr></thead>
                <tbody>{listRows.map((l) => (
                  <tr key={l.id} className="a-tr cursor-pointer" onClick={() => open(l.id)}>
                    <td className="a-td"><div className="flex items-center gap-3"><Avatar name={nameOf(l)} size={30} /><div className="min-w-0"><div className="truncate font-semibold">{nameOf(l)}</div><div className="a-faint truncate text-xs">{l.phone && l.name ? formatPhone(l.phone) : l.email}</div></div></div></td>
                    <td className="a-td">{l.interest ? <Chip tone="brand">{interestL[l.interest] ?? l.interest}</Chip> : <span className="a-faint">-</span>}</td>
                    <td className="a-td a-muted">{sourceL[l.source] ?? l.source}</td>
                    <td className="a-td"><Chip tone={l.status === "WON" ? "ok" : l.status === "LOST" ? "bad" : undefined}>{leadStatus[l.status]}</Chip></td>
                    <td className="a-td num">{l.value > 0 ? brl0(l.value) : <span className="a-faint">-</span>}</td>
                    <td className="a-td a-muted num">{new Date(l.createdAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
                    <td className="a-td a-muted">{ago(l.lastAt)}</td>
                    <td className="a-td a-muted">{l.ownerName?.split(" ")[0] ?? <span className="a-faint">-</span>}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {leads.length === 0 && <div className="a-card mt-4"><Empty icon={<Bot size={20} />} title="Ainda não há leads" hint="Eles chegam sozinhos pelo site, pelo chat da Pérola e pelo WhatsApp. Você também pode cadastrar um à mão." action={<button className="a-btn a-btn-primary mt-2" onClick={() => setCreating(true)}><Plus size={16} />Novo lead</button>} /></div>}

      {openId && <LeadDrawer id={openId} staff={staff} meId={meId} onClose={() => open(null)} onChanged={(p) => patchLocal(openId, p)} onMove={(s) => requestMove(openId, s)} onRefresh={() => router.refresh()} />}
      {creating && <NewLeadModal onClose={() => { setCreating(false); url(openId); }} onCreated={(id) => { setCreating(false); router.refresh(); open(id); }} />}
      {lost && <LostModal lead={lost.lead} onCancel={() => setLost(null)} onConfirm={(reason) => { const id = lost.lead.id; setLost(null); void move(id, "LOST", reason); }} />}
      {toast && <div className="fixed bottom-5 left-1/2 z-[120] -translate-x-1/2 rounded-[10px] border px-4 py-2.5 text-[13px] font-semibold shadow-2xl" style={{ background: "var(--raise)", borderColor: "var(--line-2)" }} role="status">{toast}</div>}
    </>
  );
}
