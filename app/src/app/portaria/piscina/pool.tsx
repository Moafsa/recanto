"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, Search, ShieldAlert, XCircle } from "lucide-react";
import { Scanner, tokenFrom } from "../../admin/portaria/portaria";
import { GateTabs } from "../../admin/portaria/tabs";
import { Chip } from "../../admin/ui";
import { brl } from "@/lib/park";
import type { Pay } from "@/lib/ticket-prices";
import type { PoolView } from "@/lib/tickets";

type PassRow = { token: string; holder: string; phone: string | null; names: string[]; people: number; withPool: number };
type Hit = { titleId: string; code: string; holder: string };
const PAYS: [Pay, string][] = [["PIX", "PIX"], ["DINHEIRO", "Dinheiro"], ["CARTAO", "Cartão"]];
const hm = (d: string) => new Date(d).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const getJson = (url: string) => fetch(url).then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }));

export default function Pool({ initialToken }: { initialToken: string | null }) {
  const [scan, setScan] = useState(false);
  const [view, setView] = useState<PoolView | null>(null);
  const [err, setErr] = useState(""); const [done, setDone] = useState("");
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [pay, setPay] = useState<Pay>("PIX");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [passes, setPasses] = useState<PassRow[]>([]); const [hits, setHits] = useState<Hit[]>([]);
  const handled = useRef<string | null>(null);

  const open = useCallback(async (qs: string) => {
    setErr(""); setDone(""); setScan(false); setQ("");
    const r = await getJson(`/api/admin/portaria/pool?${qs}`);
    if (!r.ok) { setView(null); return setErr(r.d.error || "Não encontrado"); }
    const v = r.d as PoolView; setView(v);
    setSel(Object.fromEntries(v.people.map((p) => [p.id, p.pool && !p.poolAt])));
  }, []);
  const onToken = useCallback((t: string) => { if (handled.current === t) return; handled.current = t; setTimeout(() => { handled.current = null; }, 2500); void open(`c=${encodeURIComponent(t)}`); }, [open]);
  useEffect(() => { if (initialToken) void open(`c=${encodeURIComponent(initialToken)}`); }, [initialToken, open]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      const [a, b] = await Promise.all([getJson("/api/admin/portaria/pool"), getJson(`/api/admin/portaria/lookup?q=${encodeURIComponent(q.trim())}`)]);
      setPasses(a.d.passes ?? []); setHits(b.d.results ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const found = q.trim().length < 2 ? [] : passes.filter((p) => norm(`${p.holder} ${p.names.join(" ")} ${p.phone ?? ""}`).includes(norm(q.trim())));

  const chosen = view?.people.filter((p) => sel[p.id]) ?? [];
  const entering = chosen.filter((p) => p.pool), paying = chosen.filter((p) => p.upgrade);
  const due = paying.reduce((s, p) => s + (p.upgrade?.[pay] ?? 0), 0);

  async function act(action: "enter" | "upgrade") {
    if (!view) return;
    const ids = (action === "enter" ? entering : paying).map((p) => p.id);
    if (action === "upgrade" && !window.confirm(`Você RECEBEU ${brl(due)} em ${PAYS.find((x) => x[0] === pay)![1]}? A piscina será liberada para ${ids.length} pessoa(s).`)) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/admin/portaria/pool", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: view.token, ids, action, payment: pay }) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setErr(d.error || "Não foi possível registrar");
    await open(`c=${encodeURIComponent(view.token)}`);
    setDone(action === "upgrade" ? `Diferença de ${brl(d.total)} registrada. Piscina liberada: agora toque em "Registrar entrada na piscina".` : `Entrada na piscina registrada (${d.count}).`);
  }

  const yes = view?.people.filter((p) => p.pool).length ?? 0, total = view?.people.length ?? 0;
  const color = !view ? "" : yes === 0 ? "var(--bad)" : yes < total || view.warnings.length ? "var(--warn)" : "var(--ok)";
  const headline = yes === 0 ? "Não pode usar a piscina" : yes < total ? `${yes} de ${total} podem usar a piscina` : total > 1 ? "Todos podem usar a piscina" : "Pode usar a piscina";

  return (
    <>
      <GateTabs on="piscina" />
      <div className="mx-auto grid max-w-[760px] gap-4">
        {scan && <Scanner onToken={onToken} onClose={() => setScan(false)} />}
        <div className="a-card p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            <button className="a-btn a-btn-primary h-12 flex-1 sm:flex-none" onClick={() => { setScan(true); setView(null); setDone(""); setErr(""); }}><Camera size={18} />Ler QR na piscina</button>
            <div className="relative min-w-[220px] flex-[2]"><Search size={16} className="a-faint absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sem QR? Busque nome ou telefone" className="a-input h-12 pl-9" aria-label="Buscar pelo nome ou telefone" /></div>
          </div>
          {q.trim().length >= 2 && (
            <ul className="mt-3 grid gap-1.5">
              {found.map((p) => <li key={p.token}><button className="w-full rounded-[10px] px-3 py-2.5 text-left hover:bg-[var(--raise)]" onClick={() => open(`c=${encodeURIComponent(p.token)}`)}><b className="block">{p.holder}</b><span className="a-faint block text-xs">Visitante de hoje · {p.people} pessoa(s), {p.withPool} com piscina</span></button></li>)}
              {hits.map((h) => <li key={h.titleId}><button className="w-full rounded-[10px] px-3 py-2.5 text-left hover:bg-[var(--raise)]" onClick={() => open(`titleId=${h.titleId}`)}><b className="block">{h.holder}</b><span className="a-faint block text-xs">Sócio · título {h.code}</span></button></li>)}
              {!found.length && !hits.length && <li className="a-muted px-1 py-2 text-[13px]">Ninguém encontrado entre os visitantes de hoje e os sócios.</li>}
            </ul>
          )}
        </div>

        {done && <p className="a-card flex items-center gap-2 px-5 py-4 text-[14px] font-semibold" style={{ color: "var(--ok)" }} role="status"><CheckCircle2 size={18} />{done}</p>}
        {err && <p className="a-card flex items-center gap-2 px-5 py-4 text-[14px] font-semibold" style={{ color: "var(--bad)" }} role="alert"><ShieldAlert size={18} />{err}</p>}

        {view && (
          <section className="a-card overflow-hidden" aria-label="Resultado da leitura">
            <div className="px-5 py-5" style={{ background: `color-mix(in srgb, ${color} 14%, var(--panel))`, borderBottom: `1px solid color-mix(in srgb, ${color} 40%, var(--line))` }}>
              <div className="flex items-center gap-3 text-[22px] font-extrabold leading-tight" style={{ color }} role="status">{yes === 0 ? <XCircle size={30} /> : yes < total ? <AlertTriangle size={30} /> : <CheckCircle2 size={30} />}{view.blocked ?? headline}</div>
              <div className="mt-2 text-[17px] font-bold">{view.title}</div>
              <div className="a-muted text-[13px]">{view.subtitle}</div>
              {view.warnings.map((w) => <div key={w} className="mt-1.5 text-[13px] font-semibold" style={{ color: "var(--warn)" }}>{w}</div>)}
            </div>
            <ul className="grid gap-2 p-3 sm:p-4">
              {view.people.map((p) => {
                const selectable = view.kind !== "MEMBER" && (p.pool || !!p.upgrade);
                const focus = view.kind === "MEMBER" && p.id === view.focusId;
                return (
                  <li key={p.id} className="a-card-flat p-3" style={{ borderColor: focus || (selectable && sel[p.id]) ? "var(--brand-hi)" : undefined }}>
                    <label className="flex items-center gap-3" style={{ cursor: selectable ? "pointer" : "default" }}>
                      {selectable && <input type="checkbox" className="h-5 w-5 accent-[#2f7df0]" checked={!!sel[p.id]} onChange={(e) => setSel({ ...sel, [p.id]: e.target.checked })} aria-label={`Selecionar ${p.name}`} />}
                      {p.photo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/photo/${p.photo.kind}/${p.photo.id}?v=${p.photo.v}`} alt={`Foto de ${p.name}`} className="h-14 w-14 shrink-0 rounded-[12px] object-cover" />}
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{p.name}</span><span className="a-faint block text-xs">{p.detail}{p.poolAt ? ` · já entrou na piscina às ${hm(p.poolAt)}` : ""}</span>{p.reason && <span className="block text-xs" style={{ color: "var(--bad)" }}>{p.reason}{p.upgrade ? ` · diferença ${brl(p.upgrade[pay])}` : ""}</span>}</span>
                      <Chip tone={p.pool ? (p.poolAt ? "warn" : "ok") : "bad"}>{p.pool ? "Piscina: pode" : "Piscina: não"}</Chip>
                    </label>
                  </li>
                );
              })}
            </ul>
            {view.kind !== "MEMBER" && (
              <div className="grid gap-3 border-t p-4" style={{ borderColor: "var(--line)" }}>
                {entering.length > 0 && <button disabled={busy} onClick={() => act("enter")} className="a-btn a-btn-primary h-12 text-[15px]">Registrar entrada na piscina ({entering.length})</button>}
                {view.people.some((p) => p.upgrade) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="a-input h-12 w-36" value={pay} onChange={(e) => setPay(e.target.value as Pay)} aria-label="Forma de pagamento da diferença">{PAYS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <button disabled={busy || !paying.length} onClick={() => act("upgrade")} className="a-btn h-12 flex-1">{paying.length ? `Recebi ${brl(due)}: liberar piscina (${paying.length})` : "Marque quem vai pagar a diferença"}</button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
