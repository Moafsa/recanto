"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, CheckCircle2, ScanLine, Search, ShieldAlert, UserPlus, Users, X } from "lucide-react";
import { Avatar, Chip, Empty, cx } from "../ui";
import QRCode from "qrcode";
import { PARK, brl } from "@/lib/park";
import { unitPrice, type Kind, type Pay, type TicketPrices } from "@/lib/ticket-prices";
import { GateTabs } from "./tabs";
import GroupDesk from "./group-desk";
import GroupCash from "../grupos/group-cash";
import { formatPhone } from "@/lib/phone";

/** Foto da pessoa (ou iniciais se ainda não tem foto). */
function Face({ p, size }: { p: Person; size: number }) {
  const ini = p.name.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, "")).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "#";
  return p.photoV ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/photo/${p.photoKind}/${p.photoId}?v=${p.photoV}`} alt={`Foto de ${p.name}`} className="shrink-0 rounded-[14px] object-cover" style={{ width: size, height: size }} /> : <span className="grid shrink-0 place-items-center rounded-[14px] font-bold" style={{ width: size, height: size, background: "var(--raise)", color: "var(--faint)", fontSize: size * 0.34 }} title="Sem foto cadastrada. Confira um documento.">{ini}</span>;
}

type Person = { token: string; kind: "MEMBER" | "DEPENDENT"; titleId: string; dependentId: string | null; name: string; relation: string; age: number | null; titleCode: string; titleStatus: string; validUntil: string | null; level: "ok" | "warn" | "denied"; reasons: string[]; lastToday: string | null; photoKind: "USER" | "DEPENDENT"; photoId: string; photoV: number | null; birth: string | null; cpfMasked: string | null; holderName: string; holderPhone: string | null };
type Lookup = { scannedId: string | null; family: Person[] };
type Row = { id: string; at: string; kind: string; name: string; relation: string | null; title: string | null; result: string; reason: string | null; method: string; by: string | null; adults: number | null; children: number | null };
type Today = { counts: { socios: number; dependentes: number; visitantes: number; negados: number }; rows: Row[] };
type Hit = { titleId: string; code: string; holder: string; status: string; deps: number; match: string | null };

const hm = (d: string) => new Date(d).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const LEVEL = { ok: { t: "Liberado", c: "ok" as const, color: "var(--ok)" }, warn: { t: "Atenção", c: "warn" as const, color: "var(--warn)" }, denied: { t: "Negado", c: "bad" as const, color: "var(--bad)" } };
export const tokenFrom = (text: string) => { try { const u = new URL(text); return u.searchParams.get("c") || (u.pathname.startsWith("/ingresso/") ? decodeURIComponent(u.pathname.slice(10)) : text); } catch { return text; } };
const isPass = (t: string) => { try { return atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")).startsWith("P:"); } catch { return false; } };
const post = async (url: string, body: object) => { const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as Record<string, any>; };

export function Scanner({ onToken, onClose }: { onToken: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null, timer: ReturnType<typeof setInterval> | null = null, alive = true;
    (async () => {
      const BD = (window as unknown as { BarcodeDetector?: new (o: object) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
      if (!BD) return setErr("Este navegador não lê QR code. Use o app de câmera do celular (ele abre o link da carteirinha) ou busque pelo nome.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!alive || !video.current) return;
        video.current.srcObject = stream; await video.current.play();
        const det = new BD({ formats: ["qr_code"] });
        timer = setInterval(async () => {
          if (!video.current || video.current.readyState < 2) return;
          const r = await det.detect(video.current).catch(() => []);
          if (r[0]?.rawValue) { onToken(tokenFrom(r[0].rawValue)); }
        }, 350);
      } catch { setErr("Não foi possível abrir a câmera. Permita o acesso à câmera no navegador ou busque pelo nome."); }
    })();
    return () => { alive = false; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onToken]);
  return (
    <div className="a-card overflow-hidden">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)" }}><span className="a-title text-[14px]">Aponte para o QR da carteirinha</span><button onClick={onClose} className="a-icon-btn" aria-label="Fechar câmera"><X size={18} /></button></div>
      {err ? <p className="a-muted p-5 text-[13px]" role="alert">{err}</p> : <div className="relative bg-black"><video ref={video} playsInline muted className="mx-auto max-h-[52vh] w-full object-cover" /><div className="pointer-events-none absolute inset-0 grid place-items-center"><div className="h-48 w-48 rounded-[20px] border-2" style={{ borderColor: "var(--brand-hi)", boxShadow: "0 0 0 999px rgb(0 0 0 / .45)" }} /></div></div>}
    </div>
  );
}

type Visitor = { name: string; phone: string; payment: Pay; note: string; corkage: boolean; sellerId: string; people: { key: number; name: string; kind: Kind; pool: boolean }[] };
const newVisitor = (): Visitor => ({ name: "", phone: "", payment: "PIX", note: "", corkage: false, sellerId: "", people: [{ key: 1, name: "", kind: "ADULT", pool: true }] });
type Sold = { seller: string | null; sellerKept: boolean; total: number; corkage: number; link: string; sent: boolean; whatsapp: string | null; lead: boolean; member: boolean; withPool: number; people: number; svg: string };

export default function Portaria({ initialToken, prices, isAdmin, sellers }: { initialToken: string | null; prices: TicketPrices; isAdmin: boolean; sellers: { id: string; name: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState(""); const [hits, setHits] = useState<Hit[] | null>(null);
  const [look, setLook] = useState<Lookup | null>(null); const [lookErr, setLookErr] = useState("");
  const [sel, setSel] = useState<Record<string, boolean>>({}); const [over, setOver] = useState<Record<string, string>>({});
  const [scan, setScan] = useState(false); const [method, setMethod] = useState<"QR" | "MANUAL">("MANUAL");
  const [busy, setBusy] = useState(false); const [done, setDone] = useState("");
  const [today, setToday] = useState<Today | null>(null);
  const [vis, setVis] = useState<Visitor>(newVisitor); const [visOpen, setVisOpen] = useState(false); const [visErr, setVisErr] = useState(""); const [sold, setSold] = useState<Sold | null>(null);
  const visTotal = vis.people.reduce((s, p) => s + unitPrice(prices, p.kind, p.pool, vis.payment), vis.corkage ? prices.corkage : 0);
  const [fee, setFee] = useState<{ open: boolean; name: string; payment: Pay; msg: string }>({ open: false, name: "", payment: "PIX", msg: "" });
  async function chargeFee(e: React.FormEvent) {
    e.preventDefault();
    if (!window.confirm(`Você RECEBEU ${brl(prices.corkage)} de taxa de rolha de ${fee.name}?`)) return;
    setBusy(true);
    const r = await post("/api/admin/portaria/corkage", { action: "add", name: fee.name, payment: fee.payment });
    setBusy(false);
    setFee(r.ok ? { open: true, name: "", payment: fee.payment, msg: `Taxa de rolha registrada: ${brl(r.cents)}.` } : { ...fee, msg: r.error || "Erro" });
  }
  const addPerson = (kind: Kind) => setVis((v) => ({ ...v, people: [...v.people, { key: Math.max(0, ...v.people.map((p) => p.key)) + 1, name: "", kind, pool: v.people.at(-1)?.pool ?? true }] }));
  const setPerson = (key: number, data: Partial<Visitor["people"][number]>) => setVis((v) => ({ ...v, people: v.people.map((p) => (p.key === key ? { ...p, ...data } : p)) }));
  const handled = useRef<string | null>(null);

  const loadToday = useCallback(async () => { const r = await fetch("/api/admin/portaria/today").then((x) => (x.ok ? x.json() : null)).catch(() => null); if (r) setToday(r); }, []);
  useEffect(() => { void loadToday(); const t = setInterval(() => document.visibilityState === "visible" && loadToday(), 15000); return () => clearInterval(t); }, [loadToday]);

  const open = useCallback(async (qs: string, m: "QR" | "MANUAL") => {
    const c = new URLSearchParams(qs).get("c");
    if (c && isPass(c)) { router.push(`/portaria/piscina?c=${encodeURIComponent(c)}`); return; } // ingresso de visitante: quem confere é a tela da piscina
    setLookErr(""); setDone(""); setHits(null); setScan(false); setMethod(m);
    const r = await fetch(`/api/admin/portaria/lookup?${qs}`); const d = await r.json().catch(() => ({}));
    if (!r.ok) { setLook(null); setLookErr(d.error || "Não encontrado"); return; }
    const l = d as Lookup; setLook(l); setOver({});
    setSel(Object.fromEntries(l.family.map((p) => [p.token, p.level !== "denied" && !p.lastToday && (l.scannedId ? p.dependentId === l.scannedId || (!p.dependentId && !l.scannedId) : true)])));
  }, [router]);
  const onToken = useCallback((t: string) => { if (handled.current === t) return; handled.current = t; setTimeout(() => { handled.current = null; }, 2500); void open(`c=${encodeURIComponent(t)}`, "QR"); }, [open]);
  useEffect(() => { if (initialToken) void open(`c=${encodeURIComponent(initialToken)}`, "QR"); }, [initialToken, open]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(async () => { const r = await fetch(`/api/admin/portaria/lookup?q=${encodeURIComponent(q.trim())}`).then((x) => x.json()).catch(() => null); setHits(r?.results ?? []); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const chosen = look?.family.filter((p) => sel[p.token]) ?? [];
  async function register() {
    if (!chosen.length) return; setBusy(true); setDone("");
    const entries = chosen.map((p) => ({ token: p.token, override: p.level === "denied" || undefined, reason: over[p.token] }));
    const r = await post("/api/admin/portaria/entry", { method, entries });
    setBusy(false);
    if (r.ok) { setDone(`Entrada registrada: ${chosen.map((p) => p.name.split(" ")[0]).join(", ")}.`); setLook(null); setQ(""); void loadToday(); router.replace("/portaria", { scroll: false }); }
    else setLookErr((r.results as { ok: boolean; name?: string; error?: string }[] | undefined)?.filter((x) => !x.ok).map((x) => x.error).join(" ") || r.error || "Não foi possível registrar");
  }
  async function deny() {
    if (!look) return; await post("/api/admin/portaria/entry", { method, entries: (chosen.length ? chosen : look.family.slice(0, 1)).map((p) => ({ token: p.token, deny: true })) });
    setDone("Tentativa negada registrada."); setLook(null); void loadToday();
  }
  async function visitor(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setVisErr(""); setSold(null);
    const r = await post("/api/admin/portaria/visitor", { name: vis.name || undefined, phone: vis.phone || undefined, payment: vis.payment, note: vis.note || undefined, corkage: vis.corkage, sellerId: vis.sellerId || undefined, people: vis.people.map((p) => ({ name: p.name || undefined, kind: p.kind, pool: p.pool })) });
    setBusy(false);
    if (!r.ok) return setVisErr(r.error || "Erro");
    const svg = await QRCode.toString(r.link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1220", light: "#ffffff" } }).catch(() => "");
    setSold({ ...(r as unknown as Sold), svg });
    setVis(newVisitor()); void loadToday();
  }

  const head = look?.family[0];
  const counts = today?.counts;
  return (
    <>
      <GateTabs on="entrada" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-[22px] font-extrabold leading-tight tracking-tight sm:text-2xl">Portaria</h1><p className="a-muted mt-1 text-[13.5px]">Leia a carteirinha digital ou busque pelo nome, CPF, telefone ou nº do título.</p></div>
        <div className="grid grid-cols-4 gap-2 text-center" aria-label="Entradas de hoje">
          {[["Sócios", counts?.socios], ["Dependentes", counts?.dependentes], ["Visitantes", counts?.visitantes], ["Negados", counts?.negados]].map(([l, v]) => (
            <div key={l as string} className="a-card-flat px-3.5 py-2"><div className="num text-xl font-extrabold leading-tight" style={{ color: l === "Negados" && Number(v) > 0 ? "var(--bad)" : undefined }}>{v ?? "-"}</div><div className="a-faint text-[11px] font-semibold">{l}</div></div>))}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-5">
          {scan && <Scanner onToken={onToken} onClose={() => setScan(false)} />}
          <div className="a-card p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              <button className="a-btn a-btn-primary h-11 flex-1 sm:flex-none" onClick={() => { setScan(true); setLook(null); setDone(""); }}><Camera size={18} />Ler QR da carteirinha</button>
              <div className="relative min-w-[220px] flex-[2]"><Search size={16} className="a-faint absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF, telefone ou nº do título" className="a-input h-11 pl-9" aria-label="Buscar sócio" /></div>
            </div>
            {hits && (
              <ul className="mt-3 grid gap-1.5">
                {hits.length === 0 && <li className="a-muted px-1 py-2 text-[13px]">Nenhum sócio encontrado. Se for visitante, registre abaixo em &ldquo;Visitante (diária)&rdquo;.</li>}
                {hits.map((h) => (
                  <li key={h.titleId}><button onClick={() => open(`titleId=${h.titleId}`, "MANUAL")} className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left hover:bg-[var(--raise)]">
                    <Avatar name={h.holder} size={34} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{h.holder}</span><span className="a-faint block truncate text-xs">Título {h.code} · {h.deps} dependente{h.deps === 1 ? "" : "s"}{h.match ? ` · ${h.match}` : ""}</span></span>
                    <Chip tone={h.status === "ACTIVE" ? "ok" : "bad"}>{h.status === "ACTIVE" ? "Ativo" : h.status === "EXPIRED" ? "Vencido" : h.status === "OVERDUE" ? "Em atraso" : "Pendente"}</Chip></button></li>))}
              </ul>
            )}
          </div>

          {done && <p className="a-card flex items-center gap-2 px-5 py-4 text-[14px] font-semibold" style={{ borderColor: "rgb(60 207 134 / .4)", color: "var(--ok)" }} role="status"><CheckCircle2 size={18} />{done}</p>}
          {lookErr && <p className="a-card flex items-center gap-2 px-5 py-4 text-[14px] font-semibold" style={{ borderColor: "rgb(242 100 92 / .4)", color: "var(--bad)" }} role="alert"><ShieldAlert size={18} />{lookErr}</p>}

          {look && head && (
            <section className="a-card overflow-hidden" aria-label="Resultado da leitura">
              {(() => { const sc = look.family.find((p) => (look.scannedId ? p.dependentId === look.scannedId : !p.dependentId)) ?? head; const L = LEVEL[sc.level]; return (
                <div style={{ background: `color-mix(in srgb, ${L.color} 14%, var(--panel))`, borderBottom: `1px solid color-mix(in srgb, ${L.color} 40%, var(--line))` }}>
                  <div className="flex flex-wrap items-center gap-4 px-5 pt-5">
                    <Face p={sc} size={112} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-wide" style={{ color: L.color }}>{sc.level === "denied" ? <ShieldAlert size={16} /> : sc.level === "warn" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}{L.t}</div>
                      <div className="mt-0.5 text-[24px] font-extrabold leading-tight">{sc.name}</div>
                      <div className="a-muted mt-1 text-[14px]">{sc.relation}{sc.age !== null ? `, ${sc.age} anos` : ""}{sc.birth ? ` · nasc. ${sc.birth}` : ""}</div>
                      {sc.cpfMasked && <div className="a-faint mt-0.5 text-[12.5px]">CPF {sc.cpfMasked}</div>}
                      {!sc.photoV && <div className="mt-1.5 text-[12.5px] font-semibold" style={{ color: "var(--warn)" }}>Sem foto cadastrada: confira um documento</div>}
                    </div>
                  </div>
                  <dl className="mt-4 grid gap-x-6 gap-y-1 px-5 pb-4 text-[13px] sm:grid-cols-3">
                    <div><dt className="a-faint text-[11.5px] font-semibold">Titular</dt><dd className="font-bold">{sc.holderName}</dd></div>
                    <div><dt className="a-faint text-[11.5px] font-semibold">Telefone do titular</dt><dd className="font-bold">{formatPhone(sc.holderPhone) || "-"}</dd></div>
                    <div><dt className="a-faint text-[11.5px] font-semibold">Título</dt><dd className="font-bold">{sc.titleCode}{sc.validUntil ? ` · até ${new Date(sc.validUntil).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}</dd></div>
                  </dl>
                </div>); })()}
              <div className="p-3 sm:p-4">
                <div className="a-h px-2 pb-2">Quem está entrando ({look.family.length} no título)</div>
                <ul className="grid gap-2">
                  {look.family.map((p) => {
                    const L = LEVEL[p.level], on = !!sel[p.token], needsOver = p.level === "denied";
                    return (
                      <li key={p.token} className="a-card-flat p-3" style={{ borderColor: on ? "var(--brand-hi)" : undefined }}>
                        <label className="flex cursor-pointer items-start gap-3">
                          <input type="checkbox" className="mt-1.5 h-5 w-5 accent-[#2f7df0]" checked={on} onChange={(e) => setSel({ ...sel, [p.token]: e.target.checked })} aria-label={`Registrar entrada de ${p.name}`} />
                          <Face p={p} size={44} />
                          <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-bold">{p.name}</span><span className="a-faint block text-xs">{p.relation}{p.age !== null ? ` · ${p.age} anos` : ""}{p.lastToday ? ` · entrou às ${hm(p.lastToday)}` : ""}</span></span>
                          <Chip tone={L.c}>{L.t}</Chip>
                        </label>
                        {p.reasons.length > 0 && <ul className="mt-2 grid gap-0.5 pl-[82px] text-[12.5px]" style={{ color: p.level === "denied" ? "var(--bad)" : "var(--warn)" }}>{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                        {needsOver && on && <div className="mt-3 pl-[82px]"><label className="a-label" htmlFor={`ov-${p.token}`}>Motivo da liberação (obrigatório e fica registrado)</label><input id={`ov-${p.token}`} className="a-input" value={over[p.token] ?? ""} onChange={(e) => setOver({ ...over, [p.token]: e.target.value })} placeholder="Ex.: pagou agora em dinheiro na secretaria" /></div>}
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button disabled={busy || !chosen.length || chosen.some((p) => p.level === "denied" && (over[p.token] ?? "").trim().length < 4)} onClick={register} className="a-btn a-btn-primary h-12 flex-1 text-[15px]"><Users size={18} />{busy ? "Registrando…" : chosen.length ? `Registrar entrada de ${chosen.length} pessoa${chosen.length > 1 ? "s" : ""}` : "Selecione quem vai entrar"}</button>
                  <button className="a-btn h-12" onClick={deny}>Negar entrada</button>
                  <a className="a-btn h-12" href={`/portaria/piscina?c=${encodeURIComponent((look.family.find((p) => (look.scannedId ? p.dependentId === look.scannedId : !p.dependentId)) ?? head).token)}`}>Conferir piscina</a>
                  <button className="a-btn a-btn-ghost h-12" onClick={() => { setLook(null); setSel({}); }}>Cancelar</button>
                </div>
              </div>
            </section>
          )}

          {head?.titleCode === "GRUPO" && <GroupCash groupId={head.titleId} focusId={head.dependentId} isAdmin={isAdmin} />}

          <GroupDesk isAdmin={isAdmin} />

          <section className="a-card">
            <button onClick={() => setVisOpen(!visOpen)} aria-expanded={visOpen} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"><span className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: "var(--brand-soft)", color: "var(--brand-text)" }}><UserPlus size={17} /></span><span><span className="a-title block">Visitante (diária)</span><span className="a-muted block text-[12.5px]">Quem não é sócio: venda o ingresso e gere o QR da família.</span></span></span><span className="a-muted text-xl leading-none">{visOpen ? "−" : "+"}</span></button>
            {visOpen && (
              <form onSubmit={visitor} className="grid gap-4 border-t p-5" style={{ borderColor: "var(--line)" }}>
                {sold && (
                  <div className="a-card-flat grid gap-3 p-4 text-center" role="status">
                    <div className="text-[15px] font-extrabold" style={{ color: "var(--ok)" }}>Ingresso gerado: {brl(sold.total)} · {sold.people} pessoa(s){prices.split ? `, ${sold.withPool} com piscina` : ""}{sold.corkage ? ` (inclui rolha ${brl(sold.corkage)})` : ""}</div>
                    <div className="mx-auto w-56 max-w-full rounded-2xl bg-white p-3" dangerouslySetInnerHTML={{ __html: sold.svg }} aria-label="QR do ingresso da família" />
                    <p className="a-muted text-[13px]">Peça para o visitante <b>apontar a câmera do celular para este QR</b>: abre o ingresso dele.{sold.sent ? " Também enviamos o link pelo WhatsApp do parque, mas pode não chegar a quem não falou com o parque nas últimas 24 h." : ""}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {sold.whatsapp && <a className="a-btn" href={sold.whatsapp} target="_blank" rel="noreferrer">Enviar pelo WhatsApp deste aparelho</a>}
                      <button type="button" className="a-btn" onClick={() => navigator.clipboard?.writeText(sold.link)}>Copiar link</button>
                      <button type="button" className="a-btn a-btn-primary" onClick={() => setSold(null)}>Próximo visitante</button>
                    </div>
                    {sold.seller && <p className="text-[13px] font-semibold">Vendedor desta venda: {sold.seller}</p>}
                    {sold.sellerKept && <p className="text-[13px] font-semibold" style={{ color: "var(--warn)" }}>Este cliente já era de {sold.seller}: a venda ficou com ele. Só o administrador muda.</p>}
                    {sold.lead && <p className="a-faint text-xs">{sold.member ? "É sócio: sem tarefa de venda." : "Virou lead e já tem tarefa para oferecer o título."}</p>}
                  </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><label className="a-label" htmlFor="v-n">Nome do responsável</label><input id="v-n" className="a-input" value={vis.name} onChange={(e) => setVis({ ...vis, name: e.target.value })} /></div>
                  <div><label className="a-label" htmlFor="v-p">WhatsApp do responsável</label><input id="v-p" className="a-input" inputMode="tel" value={vis.phone} onChange={(e) => setVis({ ...vis, phone: e.target.value })} placeholder="(54) 99999-9999" /></div>
                </div>
                <fieldset className="grid gap-2">
                  <legend className="a-label">Quem está entrando (nomes dos demais são opcionais)</legend>
                  {vis.people.map((p, i) => (
                    <div key={p.key} className="a-card-flat flex flex-wrap items-center gap-2 p-2.5">
                      <input className="a-input min-w-[140px] flex-1" value={p.name} onChange={(e) => setPerson(p.key, { name: e.target.value })} placeholder={i === 0 ? "Responsável" : `Nome da pessoa ${i + 1}`} aria-label={`Nome da pessoa ${i + 1}`} />
                      <select className="a-input w-28" value={p.kind} onChange={(e) => setPerson(p.key, { kind: e.target.value as Kind })} aria-label={`Adulto ou criança, pessoa ${i + 1}`}><option value="ADULT">Adulto</option><option value="CHILD">Criança</option></select>
                      {prices.split && <select className="a-input w-44" value={p.pool ? "1" : "0"} onChange={(e) => setPerson(p.key, { pool: e.target.value === "1" })} aria-label={`Ingresso da pessoa ${i + 1}`}><option value="1">Parque + Piscina</option><option value="0">Somente Parque</option></select>}
                      <span className="num w-20 text-right text-[13px] font-bold">{brl(unitPrice(prices, p.kind, p.pool, vis.payment))}</span>
                      <button type="button" className="a-icon-btn" disabled={vis.people.length === 1} onClick={() => setVis({ ...vis, people: vis.people.filter((x) => x.key !== p.key) })} aria-label={`Remover pessoa ${i + 1}`}><X size={16} /></button>
                    </div>
                  ))}
                  <div className="flex gap-2"><button type="button" className="a-btn a-btn-sm" onClick={() => addPerson("ADULT")}>+ Adulto</button><button type="button" className="a-btn a-btn-sm" onClick={() => addPerson("CHILD")}>+ Criança</button></div>
                </fieldset>
                <label className="flex items-center gap-2.5 text-[13.5px]"><input type="checkbox" className="h-5 w-5 accent-[#2f7df0]" checked={vis.corkage} onChange={(e) => setVis({ ...vis, corkage: e.target.checked })} /> Vai levar bebida: taxa de rolha da família ({brl(prices.corkage)})</label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><label className="a-label" htmlFor="v-pg">Pagamento</label><select id="v-pg" className="a-input" value={vis.payment} onChange={(e) => setVis({ ...vis, payment: e.target.value as Pay })}><option value="PIX">PIX</option><option value="DINHEIRO">Dinheiro</option><option value="CARTAO">Cartão</option></select></div>
                  {sellers.length > 0 && <div><label className="a-label" htmlFor="v-s">Vendedor (se alguém indicou)</label><select id="v-s" className="a-input" value={vis.sellerId} onChange={(e) => setVis({ ...vis, sellerId: e.target.value })}><option value="">Nenhum / automático</option>{sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
                  <div><label className="a-label" htmlFor="v-o">Observação</label><input id="v-o" className="a-input" value={vis.note} onChange={(e) => setVis({ ...vis, note: e.target.value })} /></div>
                </div>
                {new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) < PARK.openingDate && vis.people.some((p) => prices.split && p.pool) && <p className="text-[13px] font-semibold" style={{ color: "var(--warn)" }}>Atenção: as piscinas só abrem em {PARK.openingLabel}. Antes disso, venda &ldquo;Somente Parque&rdquo;.</p>}
                <div className="flex flex-wrap items-center gap-3"><button disabled={busy} className="a-btn a-btn-primary h-12 text-[15px]">Recebi {brl(visTotal)}: gerar ingresso</button>{visErr && <span role="alert" className="text-[13px]" style={{ color: "var(--bad)" }}>{visErr}</span>}</div>
              </form>
            )}
          </section>

          <section className="a-card">
            <button onClick={() => setFee({ ...fee, open: !fee.open, msg: "" })} aria-expanded={fee.open} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"><span><span className="a-title block">Cobrar só a taxa de rolha</span><span className="a-muted block text-[12.5px]">Para sócios ou quem já está no parque. {brl(prices.corkage)} por família ou grupo.</span></span><span className="a-muted text-xl leading-none">{fee.open ? "−" : "+"}</span></button>
            {fee.open && (
              <form onSubmit={chargeFee} className="flex flex-wrap items-center gap-2 border-t p-5" style={{ borderColor: "var(--line)" }}>
                <input className="a-input min-w-[180px] flex-1" required minLength={2} value={fee.name} onChange={(e) => setFee({ ...fee, name: e.target.value, msg: "" })} placeholder="Nome da família ou do grupo" aria-label="Nome da família ou do grupo" />
                <select className="a-input w-32" value={fee.payment} onChange={(e) => setFee({ ...fee, payment: e.target.value as Pay })} aria-label="Pagamento da rolha"><option value="PIX">PIX</option><option value="DINHEIRO">Dinheiro</option><option value="CARTAO">Cartão</option></select>
                <button disabled={busy} className="a-btn a-btn-primary">Recebi {brl(prices.corkage)}</button>
                {fee.msg && <span role="status" className="w-full text-[13px]">{fee.msg}</span>}
              </form>
            )}
          </section>
        </div>

        <aside className="a-card flex flex-col xl:sticky xl:top-20 xl:max-h-[calc(100dvh-7rem)]" aria-label="Entradas de hoje">
          <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}><h2 className="a-title">Entradas de hoje</h2><span className="a-chip num">{today?.rows.length ?? 0}</span></div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            {today === null && <div className="grid gap-2 p-4"><div className="a-skel h-12" /><div className="a-skel h-12" /><div className="a-skel h-12" /></div>}
            {today?.rows.length === 0 && <Empty icon={<ScanLine size={20} />} title="Ninguém entrou ainda hoje" hint="As entradas aparecem aqui assim que forem registradas." />}
            <ul>{today?.rows.map((r) => (
              <li key={r.id} className="flex items-start gap-3 border-b px-5 py-3 last:border-b-0" style={{ borderColor: "var(--line)" }}>
                <span className="a-faint num w-11 shrink-0 pt-0.5 text-[12.5px] font-semibold">{hm(r.at)}</span>
                <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-bold">{r.name}</div>
                  <div className="a-faint text-xs">{r.kind === "VISITOR" ? `Visitante · ${r.adults ?? 0} adulto(s), ${r.children ?? 0} criança(s)` : `${r.relation}${r.title ? ` · título ${r.title}` : ""}`}{r.by ? ` · ${r.by.split(" ")[0]}` : ""}</div>
                  {r.result === "OVERRIDE" && r.reason && <div className="mt-0.5 text-xs" style={{ color: "var(--warn)" }}>{r.reason}</div>}</div>
                <Chip tone={r.result === "DENIED" ? "bad" : r.result === "OVERRIDE" ? "warn" : "ok"}>{r.result === "DENIED" ? "Negado" : r.result === "OVERRIDE" ? "Liberado" : r.kind === "UPGRADE" ? "Pago" : "Entrou"}</Chip>
              </li>))}</ul>
          </div>
        </aside>
      </div>
    </>
  );
}
