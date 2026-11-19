"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, RefreshCw, UserX } from "lucide-react";
import { Chip, Empty } from "../ui";
import { ago } from "@/lib/time";

type Item = { id: string; name: string; active: boolean; hasLink: boolean; expiresAt: string | null; lastUsedAt: string | null };
type Issued = { name: string; url: string; qr: string; expiresAt: string };

async function call(body: object) {
  const r = await fetch("/api/admin/gate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; error?: string; url?: string; qr?: string; expiresAt?: string };
}

export default function GateAccess() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [name, setName] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [issued, setIssued] = useState<Issued | null>(null); const [copied, setCopied] = useState(false);
  const load = useCallback(async () => { const r = await fetch("/api/admin/gate").then((x) => (x.ok ? x.json() : null)).catch(() => null); if (r) setItems(r.items); }, []);
  useEffect(() => { void load(); }, [load]);

  const show = (n: string, r: { url?: string; qr?: string; expiresAt?: string }) => { if (r.url) { setIssued({ name: n, url: r.url, qr: r.qr!, expiresAt: r.expiresAt! }); setCopied(false); } };
  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await call({ action: "create", name }); setBusy(false);
    if (!r.ok) return setErr(r.error || "Erro ao criar"); show(name, r); setName(""); void load();
  }
  async function reissue(i: Item) { if (!window.confirm(`Gerar um link novo para ${i.name}? O link anterior deixa de funcionar.`)) return; const r = await call({ action: "reissue", userId: i.id }); if (r.ok) { show(i.name, r); void load(); } else setErr(r.error || "Erro"); }
  async function disable(i: Item) { if (!window.confirm(`Desativar o acesso de ${i.name}? O celular dele deixa de entrar na portaria.`)) return; const r = await call({ action: "disable", userId: i.id }); if (r.ok) void load(); else setErr(r.error || "Erro"); }
  async function copy() { if (!issued) return; try { await navigator.clipboard.writeText(issued.url); setCopied(true); } catch { /* o link continua visível para copiar à mão */ } }

  return (
    <section className="a-card p-6">
      <div className="mb-1 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-[10px]" style={{ background: "var(--brand-soft)", color: "var(--brand-text)" }}><KeyRound size={19} /></span><h3 className="a-title">Acesso da portaria</h3></div>
      <p className="a-muted mb-5 mt-2 text-[13px]">Crie um acesso para cada porteiro. Ele abre o link no celular uma vez e fica logado por 90 dias, vendo <b>somente a portaria</b> (nada de leads, cobranças ou configurações). Dá para revogar a qualquer momento.</p>

      {issued && (
        <div className="mb-5 grid gap-4 rounded-[14px] border p-5 sm:grid-cols-[auto_1fr]" style={{ borderColor: "rgb(60 207 134 / .4)", background: "rgb(60 207 134 / .06)" }} role="status">
          <div className="h-[220px] w-[220px] overflow-hidden rounded-[12px] bg-white p-1" dangerouslySetInnerHTML={{ __html: issued.qr }} aria-label="QR code do link de acesso" />
          <div className="min-w-0">
            <div className="text-[14px] font-extrabold" style={{ color: "var(--ok)" }}>Link de acesso de {issued.name}</div>
            <p className="a-muted mt-1 text-[13px]">No celular do porteiro, abra a câmera e leia este QR, ou mande o link por mensagem. <b>Este link só aparece agora.</b> Vale até {new Date(issued.expiresAt).toLocaleDateString("pt-BR")} e é pessoal: quem tiver o link entra na portaria.</p>
            <input readOnly value={issued.url} onFocus={(e) => e.currentTarget.select()} className="a-input mt-3 font-mono text-[12.5px]" aria-label="Link de acesso" />
            <div className="mt-3 flex flex-wrap gap-2"><button onClick={copy} className="a-btn a-btn-primary">{copied ? <><Check size={16} />Copiado</> : <><Copy size={16} />Copiar link</>}</button><button onClick={() => setIssued(null)} className="a-btn">Fechar</button></div>
          </div>
        </div>
      )}

      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1"><label className="a-label" htmlFor="g-name">Nome do porteiro</label><input id="g-name" className="a-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Carlos (portaria principal)" /></div>
        <button disabled={busy || name.trim().length < 2} className="a-btn a-btn-primary">{busy ? "Criando…" : "Criar acesso"}</button>
      </form>
      {err && <p className="mt-3 text-[13px]" style={{ color: "var(--bad)" }} role="alert">{err}</p>}

      <div className="mt-6">
        {items === null ? <div className="a-skel h-14" /> : items.length === 0 ? <Empty title="Nenhum porteiro cadastrado" hint="Crie o primeiro acima e leia o QR no celular dele." /> : (
          <ul className="divide-y rounded-[12px] border" style={{ borderColor: "var(--line)" }}>{items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3" style={{ borderColor: "var(--line)" }}>
              <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-bold">{i.name}</div><div className="a-faint text-xs">{i.lastUsedAt ? `Último acesso ${ago(i.lastUsedAt)}` : "Ainda não entrou"}{i.hasLink && i.expiresAt ? ` · link até ${new Date(i.expiresAt).toLocaleDateString("pt-BR")}` : ""}</div></div>
              <Chip tone={i.active && i.hasLink ? "ok" : "bad"}>{!i.active ? "Desativado" : i.hasLink ? "Ativo" : "Link vencido"}</Chip>
              <button className="a-btn a-btn-sm" onClick={() => reissue(i)}><RefreshCw size={14} />Novo link</button>
              {i.active && <button className="a-btn a-btn-sm a-btn-danger" onClick={() => disable(i)}><UserX size={14} />Desativar</button>}
            </li>))}</ul>
        )}
      </div>
    </section>
  );
}
