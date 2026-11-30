"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Printer } from "lucide-react";

async function api(body: object) {
  const r = await fetch("/api/admin/groups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; error?: string; id?: string };
}

export function NewGroup({ split }: { split: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", visitDate: "", pool: true });
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  async function go(e: React.FormEvent) { e.preventDefault(); const r = await api({ action: "create", name: f.name, visitDate: f.visitDate || undefined, pool: f.pool }); if (!r.ok) return setErr(r.error || "Erro"); router.push(`/admin/grupos/${r.id}`); }
  if (!open) return <button className="a-btn" onClick={() => setOpen(true)}>Novo grupo</button>;
  return (<form onSubmit={go} className="flex flex-wrap items-center gap-2"><input className="a-input w-56" placeholder="Nome do grupo" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus aria-label="Nome do grupo" />
    <input className="a-input w-40" type="date" value={f.visitDate} onChange={(e) => setF({ ...f, visitDate: e.target.value })} aria-label="Data da visita" />{split && <select className="a-input w-48" value={f.pool ? "1" : "0"} onChange={(e) => setF({ ...f, pool: e.target.value === "1" })} aria-label="Tipo de ingresso"><option value="1">Parque + Piscina</option><option value="0">Somente Parque</option></select>}<button className="a-btn a-btn-primary">Criar</button>{err && <span style={{ color: "var(--bad)" }} className="text-xs">{err}</span>}</form>);
}

export function GroupTools({ id, name, visitDate, note, adult, child, discount, fixed, corkage, corkagePrice, status, link, isAdmin }: { fixed: string; corkage: boolean; corkagePrice: string; id: string; name: string; visitDate: string; note: string; adult: string; child: string; discount: string; status: string; link: string; isAdmin: boolean }) {
  const router = useRouter();
  const [meta, setMeta] = useState({ name, visitDate, note });
  const [pr, setPr] = useState({ adult, child, discount, fixed });
  const [rolha, setRolha] = useState(corkage);
  const [np, setNp] = useState({ name: "", phone: "", child: false });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const num = (s: string) => Number(s.replace(",", ".")) || 0;
  const run = async (body: object, okMsg: string) => { const r = await api(body); setMsg({ ok: r.ok, t: r.ok ? okMsg : r.error || "Erro" }); if (r.ok) router.refresh(); return r.ok; };
  const locked = status === "PAID" || status === "CANCELLED" || status === "CLOSED";
  return (
    <div className="grid gap-4 print:hidden">
      {msg && <div role="status" className="a-card px-4 py-3 text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</div>}
      <div className="a-card p-5"><div className="a-title">Link da lista (único para o grupo todo)</div>
        <div className="mt-2 flex flex-wrap gap-2"><input readOnly value={link} className="a-input min-w-0 flex-1 text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Link da lista" />
          <button className="a-btn" onClick={() => { navigator.clipboard?.writeText(link); setMsg({ ok: true, t: "Link copiado." }); }}><Copy size={14} /> Copiar</button>
          <button className="a-btn" onClick={() => window.print()}><Printer size={14} /> Imprimir lista</button></div></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <form className="a-card grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); run({ action: "update", id, ...meta }, "Dados salvos."); }}>
          <div className="a-title">Dados do grupo</div>
          <input className="a-input" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} aria-label="Nome" required />
          <input className="a-input" type="date" value={meta.visitDate} onChange={(e) => setMeta({ ...meta, visitDate: e.target.value })} aria-label="Data da visita" />
          <input className="a-input" value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} placeholder="Observação" aria-label="Observação" />
          <div className="flex justify-between"><button className="a-btn" disabled={status === "CANCELLED"}>Salvar</button>
            {!locked && <button type="button" className="a-btn" onClick={() => window.confirm("Cancelar este grupo? O link da lista deixa de funcionar.") && run({ action: "cancel", id }, "Grupo cancelado.")}>Cancelar grupo</button>}</div>
        </form>
        <form className="a-card grid gap-3 p-5" onSubmit={(e) => { e.preventDefault(); run({ action: "prices", id, adult: num(pr.adult), child: num(pr.child), discount: num(pr.discount), fixed: pr.fixed.trim() ? num(pr.fixed.replace(/\./g, "")) : null, corkage: rolha }, "Valores salvos (se havia fatura, gere outra)."); }}>
          <div className="a-title">Valores (R$) {!isAdmin && <span className="a-faint text-xs font-normal">· só administrador altera</span>}</div>
          <div className="grid grid-cols-3 gap-2">{([["adult", "Adulto"], ["child", "Criança"], ["discount", "Desconto"]] as const).map(([k, l]) => (<label key={k} className="text-xs">{l}<input className="a-input mt-1 w-full" inputMode="decimal" value={pr[k]} onChange={(e) => setPr({ ...pr, [k]: e.target.value })} disabled={!isAdmin || locked} /></label>))}</div>
          <label className="text-xs">Valor fechado do grupo (R$). Vazio = calcula por pessoa<input className="a-input mt-1 w-full" inputMode="decimal" value={pr.fixed} onChange={(e) => setPr({ ...pr, fixed: e.target.value })} disabled={!isAdmin || locked} /></label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={rolha} onChange={(e) => setRolha(e.target.checked)} disabled={!isAdmin || locked} /> Cobrar taxa de rolha ({corkagePrice})</label>
          <button className="a-btn" disabled={!isAdmin || locked}>Salvar valores</button>
        </form>
      </div>
      {!locked && <form className="a-card flex flex-wrap items-center gap-2 p-5" onSubmit={async (e) => { e.preventDefault(); if (await run({ action: "add", id, name: np.name, phone: np.phone || undefined, child: np.child }, "Pessoa adicionada.")) setNp({ name: "", phone: "", child: false }); }}>
        <div className="a-title mr-2">Adicionar pessoa</div><input className="a-input w-56" placeholder="Nome" value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} required aria-label="Nome da pessoa" />
        <input className="a-input w-40" placeholder="Telefone (opcional)" value={np.phone} onChange={(e) => setNp({ ...np, phone: e.target.value })} aria-label="Telefone" />
        <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={np.child} onChange={(e) => setNp({ ...np, child: e.target.checked })} /> Criança</label><button className="a-btn">Adicionar</button></form>}
    </div>
  );
}

export function RemoveMember({ id, memberId, name }: { id: string; memberId: string; name: string }) {
  const router = useRouter();
  return <button className="a-btn a-btn-sm print:hidden" onClick={async () => { if (!window.confirm(`Remover ${name} da lista?`)) return; const r = await api({ action: "remove", id, memberId }); if (r.ok) router.refresh(); else window.alert(r.error || "Erro"); }}>Remover</button>;
}
