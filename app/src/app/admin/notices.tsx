"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Megaphone, Trash2 } from "lucide-react";

export type NoticeRow = { id: string; kind: string; text: string; from: string; to: string; state: "vigente" | "agendado" };
export type AuditRow = { id: string; when: string; channel: string; action: string; detail: string };

const kinds: Record<string, string> = { PROMO: "Promoção", REGRA: "Regra", AVISO: "Aviso" };
const field = "w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-sm outline-none focus:border-aqua";

export default function Notices({ notices, audit }: { notices: NoticeRow[]; audit: AuditRow[] }) {
  const router = useRouter();
  const [f, setF] = useState({ kind: "PROMO", text: "", startsAt: "", endsAt: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function call(body: object) {
    setBusy(true); setErr("");
    const r = await fetch("/api/admin/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error || "Erro"); return false; }
    router.refresh(); return true;
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (await call({ action: "create", kind: f.kind, text: f.text, startsAt: f.startsAt || undefined, endsAt: f.endsAt || undefined })) setF({ kind: "PROMO", text: "", startsAt: "", endsAt: "" });
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <div className="glass rounded-3xl p-6">
        <div className="mb-1 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-teal/20 text-aqua"><Megaphone size={20} /></span><h3 className="font-display text-2xl">Avisos da Pérola</h3></div>
        <p className="mb-5 text-sm text-cream/60">Promoções e regras que a Pérola passa a seguir nas conversas, e que somem sozinhas no fim do prazo. O dono também pode criar tudo isto direto pelo WhatsApp. Não muda os preços do site nem cobranças já emitidas.</p>
        <form onSubmit={create} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <select className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <input className={field} placeholder="Ex.: Neste fim de semana a diária do adulto é R$ 80 no PIX." value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} required minLength={8} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-cream/60">Começa em (vazio = agora)<input type="datetime-local" className={`${field} mt-1`} value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></label>
            <label className="text-xs text-cream/60">Termina em (vazio = até encerrar)<input type="datetime-local" className={`${field} mt-1`} value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></label>
          </div>
          {err && <div className="text-sm text-coral">{err}</div>}
          <button disabled={busy} className="justify-self-start rounded-full bg-aqua px-6 py-2.5 text-sm font-bold text-ink disabled:opacity-50">{busy ? "Salvando…" : "Publicar aviso"}</button>
        </form>
      </div>

      <div className="glass rounded-3xl p-6">
        <h3 className="mb-4 font-display text-xl">Vigentes e agendados</h3>
        {notices.length === 0 ? <p className="text-sm text-cream/50">Nenhum aviso ativo. A Pérola usa a tabela normal.</p> : (
          <ul className="grid gap-3">{notices.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-4 rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-bold"><span className={`rounded-full px-3 py-1 ${n.state === "vigente" ? "bg-teal/25 text-aqua" : "bg-sun/20 text-sun"}`}>{n.state === "vigente" ? "Vigente" : "Agendado"}</span><span className="rounded-full bg-white/10 px-3 py-1 text-cream/70">{kinds[n.kind] ?? n.kind}</span></div>
                <div className="text-sm">{n.text}</div>
                <div className="mt-1 text-xs text-cream/50">De {n.from} até {n.to}</div>
              </div>
              <button disabled={busy} onClick={() => call({ action: "end", id: n.id })} title="Encerrar agora" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 text-cream/70 hover:border-coral hover:text-coral"><Trash2 size={16} /></button>
            </li>
          ))}</ul>
        )}
      </div>

      <div className="glass rounded-3xl p-6">
        <h3 className="mb-1 font-display text-xl">O que a Pérola alterou</h3>
        <p className="mb-4 text-sm text-cream/50">Registro das últimas ações feitas pela IA a pedido de clientes e do dono.</p>
        {audit.length === 0 ? <p className="text-sm text-cream/50">Nenhuma ação ainda.</p> : (
          <div className="scroll-thin max-h-96 overflow-auto"><table className="w-full text-sm"><tbody className="divide-y divide-white/5">{audit.map((a) => (
            <tr key={a.id}><td className="whitespace-nowrap py-2 pr-4 text-xs text-cream/50">{a.when}</td><td className="whitespace-nowrap py-2 pr-4 text-xs font-bold text-aqua">{a.action.replace(/_/g, " ")}</td><td className="py-2 text-cream/80">{a.detail}</td></tr>
          ))}</tbody></table></div>
        )}
      </div>
    </div>
  );
}
