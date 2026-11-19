"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bot, Globe, MessageCircle, Search, Send, UserRound } from "lucide-react";
import { Avatar, Chip, Empty, cx } from "../ui";
import MsgBody from "../msg-body";
import { formatPhone } from "@/lib/phone";
import { ago, dueLabel } from "@/lib/time";
import { interest as interestL, leadStatus } from "@/lib/labels";
import { splitEpisodes } from "@/lib/episodes";

type Row = { id: string; channel: string; name: string; phone: string | null; snippet: string; lastRole: string; lastAt: string; takeover: boolean; escalated: boolean; unseen: boolean; needs: boolean; leadId: string | null };
type Msg = { id: string; role: string; content: string; at: string; media?: { id: string; kind: string } | null };
type Thread = { id: string; channel: string; phone: string | null; takeover: boolean; name: string; messages: Msg[]; lead: { pool?: boolean; id: string; name: string | null; status: string; interest: string | null; value: number; email: string | null; tasks: { id: string; text: string; dueAt: string | null }[] } | null; member: { number: string; status: string } | null };

const FILTERS: [string, string][] = [["all", "Todas"], ["need", "Precisam de você"], ["human", "Atendimento humano"], ["ai", "Pérola"]];
const hm = (d: string) => new Date(d).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const dayKey = (d: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(d));
function dayLabel(d: string) {
  const k = dayKey(d), today = dayKey(new Date().toISOString()), y = dayKey(new Date(Date.now() - 86400000).toISOString());
  return k === today ? "Hoje" : k === y ? "Ontem" : new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" });
}
const ChannelIcon = ({ c }: { c: string }) => (c === "WHATSAPP" ? <MessageCircle size={13} aria-label="WhatsApp" /> : <Globe size={13} aria-label="Site" />);

export default function Inbox({ initialId }: { initialId: string | null }) {
  const router = useRouter();
  const [filter, setFilter] = useState("all"); const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sel, setSel] = useState<string | null>(initialId);
  const [th, setTh] = useState<Thread | null>(null); const [thErr, setThErr] = useState(false);
  const [text, setText] = useState(""); const [sending, setSending] = useState(false); const [err, setErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null); const stick = useRef(true); const scroller = useRef<HTMLDivElement>(null);

  const loadRows = useCallback(async () => {
    const r = await fetch(`/api/admin/inbox?filter=${filter}&q=${encodeURIComponent(q)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r) setRows(r.rows);
  }, [filter, q]);
  useEffect(() => { const t = setTimeout(loadRows, q ? 250 : 0); return () => clearTimeout(t); }, [loadRows, q]);
  useEffect(() => { const t = setInterval(() => document.visibilityState === "visible" && loadRows(), 10000); return () => clearInterval(t); }, [loadRows]);

  const loadThread = useCallback(async (id: string) => {
    const r = await fetch(`/api/admin/inbox/${id}`).catch(() => null);
    if (!r || !r.ok) { setThErr(true); return; }
    setThErr(false); setTh(await r.json());
  }, []);
  useEffect(() => { if (!sel) { setTh(null); return; } setTh(null); stick.current = true; void loadThread(sel); }, [sel, loadThread]);
  useEffect(() => { if (!sel) return; const t = setInterval(() => document.visibilityState === "visible" && loadThread(sel), 5000); return () => clearInterval(t); }, [sel, loadThread]);
  useEffect(() => { if (stick.current) endRef.current?.scrollIntoView({ block: "end" }); }, [th?.messages.length, th?.id]);

  const pick = (id: string | null) => { setSel(id); setErr(""); setText(""); router.replace(id ? `/admin/inbox?c=${id}` : "/admin/inbox", { scroll: false }); };
  const needCount = rows?.filter((r) => r.needs).length ?? 0;

  async function claim() {
    if (!th?.lead) return;
    const r = await fetch(`/api/admin/lead/${th.lead.id}/claim`, { method: "POST" });
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error || "Não foi possível pegar o cliente."); void loadRows(); return; }
    setErr(""); await loadThread(th.id); void loadRows();
  }
  async function post(body: object) {
    if (!th) return false;
    const r = await fetch("/api/admin/takeover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: th.id, ...body }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(r.status === 409 && j.error ? j.error : "Não foi possível concluir. Tente de novo."); return false; }
    setErr(""); await loadThread(th.id); void loadRows(); return true;
  }
  async function send() {
    const t = text.trim(); if (!t || sending) return; setSending(true); stick.current = true;
    const ok = await post({ text: t }); setSending(false); if (ok) setText("");
  }

  const episodes = useMemo(() => splitEpisodes(th?.messages ?? []).map((items) => {
    const days: { day: string; items: Msg[] }[] = [];
    for (const m of items) { const k = dayKey(m.at); const g = days[days.length - 1]; if (g && dayKey(g.items[0].at) === k) g.items.push(m); else days.push({ day: m.at, items: [m] }); }
    return { start: items[0].at, count: items.length, days };
  }), [th?.messages]);
  const canReply = th?.channel === "WHATSAPP";

  return (
    <div className="a-card grid overflow-hidden lg:grid-cols-[340px_1fr] xl:grid-cols-[340px_1fr_300px]" style={{ height: "calc(100dvh - 9.5rem)", minHeight: 480 }}>
      {/* lista */}
      <section className={cx("flex min-h-0 flex-col border-r", sel && "hidden lg:flex")} style={{ borderColor: "var(--line)" }} aria-label="Lista de conversas">
        <div className="grid gap-3 border-b p-4" style={{ borderColor: "var(--line)" }}>
          <div className="relative"><Search size={15} className="a-faint absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nome ou telefone" className="a-input pl-9" aria-label="Buscar conversas" /></div>
          <div className="flex flex-wrap gap-1.5">{FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={cx("a-chip h-7 cursor-pointer px-3", filter === k && "brand")}>{l}{k === "need" && needCount > 0 && <b className="num">{needCount}</b>}</button>))}</div>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {rows === null && <div className="grid gap-2 p-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="a-skel h-16" />)}</div>}
          {rows?.length === 0 && <Empty icon={<MessageCircle size={20} />} title="Nenhuma conversa" hint={filter === "need" ? "Nada esperando por você agora." : "As conversas do site e do WhatsApp aparecem aqui."} />}
          {rows?.map((r) => (
            <button key={r.id} onClick={() => pick(r.id)} aria-current={sel === r.id} className={cx("flex w-full items-start gap-3 border-b px-4 py-3 text-left transition-colors hover:bg-[var(--raise)]", sel === r.id && "bg-[var(--brand-soft)]")} style={{ borderColor: "var(--line)" }}>
              <div className="relative"><Avatar name={r.name} size={38} />{r.unseen && r.needs && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2" style={{ background: "var(--warn)", borderColor: "var(--panel)" }} aria-label="Precisa de resposta" />}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2"><span className={cx("truncate text-[13.5px]", r.needs ? "font-extrabold" : "font-bold")}>{r.name.match(/^\d{10,}$/) ? formatPhone(r.name) : r.name}</span><span className="a-faint shrink-0 text-[11.5px]">{ago(r.lastAt)}</span></div>
                <p className="a-muted mt-0.5 line-clamp-1 text-[12.5px]"><span className="a-faint">{r.lastRole === "user" ? "" : "Você: "}</span>{r.snippet}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5"><span className="a-faint inline-flex items-center gap-1 text-[11.5px]"><ChannelIcon c={r.channel} />{r.channel === "WHATSAPP" ? "WhatsApp" : "Site"}</span>
                  {r.needs && <Chip tone="warn">Precisa de você</Chip>}{r.takeover && !r.needs && <Chip>Humano</Chip>}{r.escalated && !r.needs && <Chip tone="brand">Escalada</Chip>}</div>
              </div>
            </button>))}
        </div>
      </section>

      {/* conversa */}
      <section className={cx("flex min-h-0 min-w-0 flex-col", !sel && "hidden lg:flex")} aria-label="Conversa">
        {!sel ? <div className="grid flex-1 place-items-center"><Empty icon={<MessageCircle size={22} />} title="Selecione uma conversa" hint="Escolha alguém na lista para ler e responder." /></div> : thErr ? <div className="grid flex-1 place-items-center"><Empty title="Conversa não encontrada" action={<button className="a-btn mt-2" onClick={() => pick(null)}>Voltar</button>} /></div> : !th ? (
          <div className="grid flex-1 content-start gap-3 p-6"><div className="a-skel h-10 w-64" /><div className="a-skel ml-auto h-12 w-72" /><div className="a-skel h-12 w-56" /></div>
        ) : (
          <>
            {th.lead?.pool && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[13px]" style={{ background: "var(--brand-soft)" }}>
                <span>Cliente <b>disponível para todos os vendedores</b>. Responder, anotar ou pegar faz dele seu.</span>
                <button className="a-btn a-btn-primary a-btn-sm" onClick={claim}>Pegar este cliente</button>
              </div>)}
            <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--line)" }}>
              <button onClick={() => pick(null)} className="a-icon-btn lg:hidden" aria-label="Voltar para a lista"><ArrowLeft size={19} /></button>
              <Avatar name={th.name} size={38} />
              <div className="min-w-0 flex-1"><div className="truncate text-[14.5px] font-extrabold">{th.name?.match(/^\d{10,}$/) ? formatPhone(th.name) : th.name}</div>
                <div className="a-muted flex items-center gap-2 text-xs"><span className="inline-flex items-center gap-1"><ChannelIcon c={th.channel} />{th.channel === "WHATSAPP" ? formatPhone(th.phone) || "WhatsApp" : "Chat do site"}</span>{th.lead && <Chip>{leadStatus[th.lead.status] ?? th.lead.status}</Chip>}{episodes.length > 1 && <Chip tone="brand">{episodes.length} atendimentos</Chip>}</div></div>
              {th.takeover
                ? <button className="a-btn a-btn-sm" onClick={() => post({ takeover: false })}><Bot size={14} />Devolver à Pérola</button>
                : <button className="a-btn a-btn-sm a-btn-primary" onClick={() => post({ takeover: true })}><UserRound size={14} />Assumir conversa</button>}
            </header>

            <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" style={{ background: "var(--panel-2)" }}>
              {episodes.length > 1 && (
                <div className="mb-5 flex flex-wrap items-center gap-1.5" aria-label="Atendimentos desta conversa">
                  <span className="a-faint mr-1 text-xs font-semibold">{episodes.length} atendimentos:</span>
                  {episodes.slice(-6).map((e, i, arr) => { const n = episodes.length - arr.length + i; return <button key={n} onClick={() => { document.getElementById(`ep-${n}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); stick.current = false; }} className="a-chip cursor-pointer hover:border-[var(--line-2)]">{new Date(e.start).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })} · {e.count}</button>; })}
                </div>
              )}
              {episodes.map((ep, n) => (
                <div key={ep.start} id={`ep-${n}`} className="mb-4 scroll-mt-4">
                  {(episodes.length > 1 || n > 0) && (
                    <div className="my-5 flex items-center gap-3" role="separator">
                      <span className="h-px flex-1" style={{ background: "var(--line-2)" }} />
                      <span className="a-chip" style={{ background: "var(--panel)", color: "var(--brand-text)", borderColor: "rgb(47 125 240 / .3)" }}>{n === 0 ? "Primeiro atendimento" : `Novo atendimento (${n + 1})`} · {new Date(ep.start).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                      <span className="h-px flex-1" style={{ background: "var(--line-2)" }} />
                    </div>
                  )}
                  {ep.days.map((g) => (
                    <div key={g.day} className="mb-3">
                      <div className="sticky top-0 z-10 mb-3 flex justify-center"><span className="a-chip capitalize" style={{ background: "var(--panel)" }}>{dayLabel(g.day)}</span></div>
                      <div className="grid gap-1.5">{g.items.map((m) => (
                        <div key={m.id} className={cx("max-w-[82%] sm:max-w-[70%]", m.role === "user" ? "justify-self-start" : "justify-self-end")}>
                          <div className="whitespace-pre-wrap break-words rounded-[16px] px-3.5 py-2 text-[14px] leading-snug" style={m.role === "user" ? { background: "var(--raise)", borderBottomLeftRadius: 6 } : { background: "var(--brand)", color: "#fff", borderBottomRightRadius: 6 }}><MsgBody content={m.content} media={m.media} /></div>
                          <div className={cx("a-faint mt-0.5 px-1 text-[11px]", m.role !== "user" && "text-right")}>{hm(m.at)}</div>
                        </div>))}</div>
                    </div>))}
                </div>))}
              {th.messages.length === 0 && <p className="a-muted text-center text-[13px]">Sem mensagens.</p>}
              <div ref={endRef} />
            </div>

            <footer className="border-t p-3" style={{ borderColor: "var(--line)" }}>
              {err && <p className="mb-2 px-1 text-[12.5px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}
              {canReply ? (
                <>
                  <div className="flex items-end gap-2">
                    <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} rows={1} className="a-input max-h-40 min-h-[40px] flex-1 resize-none" placeholder={th.takeover ? "Escreva sua resposta" : "Escrever assume a conversa e pausa a Pérola"} aria-label="Mensagem" />
                    <button onClick={send} disabled={!text.trim() || sending} className="a-btn a-btn-primary h-10 w-10 shrink-0 p-0" aria-label="Enviar"><Send size={17} /></button>
                  </div>
                  <p className="a-faint mt-1.5 px-1 text-[11.5px]">Enter envia, Shift + Enter quebra a linha. Fora das 24 h após a última mensagem do cliente, o WhatsApp pode recusar mensagens livres.</p>
                </>
              ) : <p className="a-muted px-1 py-1 text-[12.5px]">Conversas do chat do site são lidas aqui, mas o visitante não recebe respostas manuais. Se ele deixar o telefone, siga pelo WhatsApp.</p>}
            </footer>
          </>
        )}
      </section>

      {/* ficha */}
      <aside className="hidden min-h-0 overflow-y-auto border-l p-5 xl:block" style={{ borderColor: "var(--line)" }} aria-label="Detalhes do contato">
        {!th ? null : (
          <div className="grid gap-6">
            <div className="grid justify-items-center gap-2 text-center"><Avatar name={th.name} size={56} /><div className="text-[15px] font-extrabold">{th.name?.match(/^\d{10,}$/) ? formatPhone(th.name) : th.name}</div>{th.phone && <a className="a-btn a-btn-sm" target="_blank" rel="noopener" href={`https://wa.me/${th.phone}`}>Abrir no WhatsApp</a>}</div>
            {th.member && <div className="a-card-flat p-3 text-[13px]"><div className="a-h mb-1">Sócio</div>Título {th.member.number} · <b>{th.member.status === "ACTIVE" ? "ativo" : th.member.status === "OVERDUE" ? "em atraso" : th.member.status === "PENDING" ? "aguardando entrada" : "cancelado"}</b></div>}
            {th.lead ? (
              <div className="grid gap-4 text-[13px]">
                <div><div className="a-h mb-1">Lead</div><dl className="grid gap-2"><div className="flex justify-between"><dt className="a-muted">Etapa</dt><dd className="font-semibold">{leadStatus[th.lead.status]}</dd></div><div className="flex justify-between"><dt className="a-muted">Interesse</dt><dd className="font-semibold">{th.lead.interest ? interestL[th.lead.interest] : "-"}</dd></div>{th.lead.value > 0 && <div className="flex justify-between"><dt className="a-muted">Valor</dt><dd className="num font-semibold">{(th.lead.value / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}</dd></div>}{th.lead.email && <div className="flex justify-between gap-3"><dt className="a-muted">E-mail</dt><dd className="truncate font-semibold">{th.lead.email}</dd></div>}</dl></div>
                {th.lead.tasks.length > 0 && <div><div className="a-h mb-1">Tarefas abertas</div><ul className="grid gap-1.5">{th.lead.tasks.map((t) => { const d = t.dueAt ? dueLabel(t.dueAt) : null; return <li key={t.id} className="flex items-center justify-between gap-2"><span className="truncate">{t.text}</span>{d && <Chip tone={d.late ? "bad" : d.today ? "warn" : undefined}>{d.text}</Chip>}</li>; })}</ul></div>}
                <Link href={`/admin/pipeline?lead=${th.lead.id}`} className="a-btn w-full">Abrir ficha do lead</Link>
              </div>
            ) : <p className="a-muted text-center text-[13px]">Sem lead vinculado. Quando a Pérola identificar interesse, a ficha aparece aqui.</p>}
          </div>
        )}
      </aside>
    </div>
  );
}
