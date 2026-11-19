"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { cx } from "../ui";

const post = (url: string, body: object) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; error?: string; version?: number; unchanged?: boolean }));

export function RenewalForm({ cents }: { cents: number | null }) {
  const router = useRouter();
  const [v, setV] = useState(cents ? (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  return (
    <form className="a-card p-6" onSubmit={async (e) => {
      e.preventDefault();
      const n = Math.round(parseFloat(v.replace(/\./g, "").replace(",", ".")) * 100);
      if (!Number.isFinite(n) || n < 100) return setMsg({ ok: false, t: "Informe um valor válido, por exemplo 800,00" });
      const r = await post("/api/admin/settings", { renewalCents: n });
      setMsg(r.ok ? { ok: true, t: "Valor salvo." } : { ok: false, t: r.error || "Erro ao salvar" }); if (r.ok) router.refresh();
    }}>
      <h3 className="a-title">Renovação anual do título</h3>
      <p className="a-muted mb-4 mt-1 text-[13px]">Valor cobrado a cada 12 meses. Sem valor definido, o botão Renovar não aparece para o sócio. Os avisos de vencimento vão por e-mail 30, 7 e 1 dia antes.</p>
      <label className="a-label" htmlFor="rn">Valor da renovação (R$)</label>
      <div className="flex flex-wrap gap-2"><input id="rn" className="a-input max-w-48" value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="0,00" /><button className="a-btn a-btn-primary">Salvar valor</button></div>
      {msg && <p role="status" className="mt-3 text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</p>}
    </form>
  );
}

export function ContractEditor({ initial }: { initial: { version: number; title: string; body: string; provisional: boolean; accepted: number } }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title); const [body, setBody] = useState(initial.body);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const changed = title !== initial.title || body !== initial.body;
  return (
    <form className="a-card p-6" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      const r = await post("/api/admin/contract", { title, body }); setBusy(false);
      setMsg(r.ok ? { ok: true, t: r.unchanged ? "Nada mudou." : `Versão ${r.version} publicada. Os sócios verão um pedido para aceitar de novo.` } : { ok: false, t: r.error || "Erro ao publicar" }); if (r.ok) router.refresh();
    }}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h3 className="a-title">Contrato do sócio</h3><span className={cx("a-chip", initial.provisional ? "warn" : "ok")}>Versão {initial.version}{initial.provisional ? " (provisória)" : ""} · {initial.accepted} aceite{initial.accepted === 1 ? "" : "s"}</span></div>
      {initial.provisional && <p className="mb-3 mt-2 rounded-[10px] px-3 py-2 text-[13px]" style={{ background: "rgb(242 172 64 / .1)", color: "var(--warn)" }}>Este é um modelo genérico. Substitua pelo contrato oficial (revisado por advogado) antes de os sócios aceitarem.</p>}
      <p className="a-muted mb-4 text-[13px]">Publicar cria uma nova versão; as anteriores e os aceites já feitos ficam guardados. Campos automáticos: <code>{"{{nome}} {{cpf}} {{contato}} {{endereco}} {{titulo}} {{versao}} {{plano}} {{lote}} {{vigencia}} {{validade}} {{dependentes}} {{data}} {{razao_social}} {{cnpj_parque}} {{sede_parque}} {{endereco_parque}} {{email_parque}} {{whatsapp_parque}} {{cidade_parque}} {{reabertura}}"}</code></p>
      <label className="a-label" htmlFor="ct">Título</label><input id="ct" className="a-input" value={title} onChange={(e) => setTitle(e.target.value)} />
      <label className="a-label mt-4" htmlFor="cb">Texto do contrato</label><textarea id="cb" className="a-input font-mono text-[13px]" rows={22} value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="mt-4 flex flex-wrap items-center gap-3"><button disabled={busy || !changed} className="a-btn a-btn-primary">{busy ? "Publicando…" : "Publicar nova versão"}</button>{msg && <span role="status" className="text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</span>}</div>
    </form>
  );
}
