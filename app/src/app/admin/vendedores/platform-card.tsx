"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { brl } from "@/lib/park";
import { PayOutside } from "./outside";

type P = { id: string | null; percent: number; enabled: boolean; outside: boolean; pixKey: string; pixKeyType: string; pending: number; paying: number; paid: number; items: { id: string; at: string; label: string; base: number; amount: number; status: string }[] };
const ST: Record<string, string> = { PENDING: "A pagar", PAYING: "Em repasse", PAID: "Pago", CANCELLED: "Cancelada", REVERSED: "Estornada após paga" };

export function PlatformCard({ p }: { p: P }) {
  const router = useRouter();
  const [f, setF] = useState({ enabled: p.enabled, outside: p.outside, pixKey: p.pixKey, pixKeyType: p.pixKeyType || "CNPJ" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const post = async (url: string, body: object) => { setBusy(true); const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const d = await r.json().catch(() => ({})); setBusy(false); return { ok: r.ok, d }; };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await post("/api/admin/platform", f);
    setMsg({ ok: r.ok, t: r.ok ? "Salvo." : r.d.error || "Erro" }); if (r.ok) router.refresh();
  }
  async function pay() {
    if (!p.id || !window.confirm(`Enviar agora por PIX (Asaas) ${brl(p.pending)} para a plataforma? Isso movimenta dinheiro de verdade.`)) return;
    const r = await post("/api/admin/sellers/payout", { action: "pay", sellerId: p.id });
    setMsg({ ok: r.ok && r.d.ok !== false, t: (r.d.messages ?? [r.d.error ?? "Erro"]).join(" · ") }); router.refresh();
  }
  return (
    <section className="a-card mt-8 grid gap-4 p-5" aria-label="Taxa da plataforma">
      <div><h2 className="a-title">Taxa da plataforma (quando não há split)</h2><p className="a-muted mt-1 text-[12.5px]">Nas cobranças do Asaas o split já separa a taxa. Aqui ela acumula quando o split não funciona e é repassada como a comissão do vendedor: PIX no fim do dia, junto com o repasse automático. Percentual: <b>{p.percent ? `${String(p.percent).replace(".", ",")}%` : "não definido (Integrações → Asaas)"}</b>. Só vale para o que for recebido depois de ligar.</p></div>
      <form onSubmit={save} className="grid gap-3">
        <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /><span><b>Cobrar a entrada paga pelo QR do PIX Automático</b><span className="a-faint block text-xs">É a primeira cobrança, que não aceita split.</span></span></label>
        <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" disabled={!f.enabled} checked={f.enabled && f.outside} onChange={(e) => setF({ ...f, outside: e.target.checked })} /><span><b>Cobrar também o que é recebido fora do Asaas</b><span className="a-faint block text-xs">Ingressos, diferença da piscina, taxa de rolha, grupo no balcão e título com baixa manual.</span></span></label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">Tipo da chave<select className="a-input mt-1 block w-36" value={f.pixKeyType} onChange={(e) => setF({ ...f, pixKeyType: e.target.value })}><option value="CPF">CPF</option><option value="CNPJ">CNPJ</option><option value="EMAIL">E-mail</option><option value="PHONE">Celular</option><option value="EVP">Chave aleatória</option></select></label>
          <label className="min-w-52 flex-1 text-xs">Chave PIX da plataforma<input className="a-input mt-1 w-full" value={f.pixKey} onChange={(e) => setF({ ...f, pixKey: e.target.value })} placeholder="Sem chave, o valor só acumula" /></label>
          <button className="a-btn a-btn-primary" disabled={busy}>Salvar</button>
        </div>
        {msg && <p role="status" className="text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</p>}
      </form>
      {p.id && <>
        <div className="grid grid-cols-3 gap-3 text-[13px]"><div><div className="a-faint text-xs">A pagar</div><b className="num">{brl(p.pending)}</b></div><div><div className="a-faint text-xs">Em repasse</div><b className="num">{brl(p.paying)}</b></div><div><div className="a-faint text-xs">Já pago</div><b className="num">{brl(p.paid)}</b></div></div>
        <div className="flex flex-wrap gap-2"><button type="button" className="a-btn a-btn-sm" disabled={busy || p.pending < 1 || !p.pixKey} onClick={pay}><Send size={13} /> Pagar {p.pending > 0 ? brl(p.pending) : ""}</button><PayOutside sellerId={p.id} name="Plataforma (taxa)" disabled={p.pending < 1} /></div>
        {p.items.length > 0 && <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr className="a-faint text-left text-xs"><th className="p-2">Data</th><th className="p-2">Origem</th><th className="p-2 text-right">Recebido</th><th className="p-2 text-right">Taxa</th><th className="p-2">Situação</th></tr></thead>
          <tbody>{p.items.map((x) => <tr key={x.id} className="border-t" style={{ borderColor: "var(--line)" }}><td className="p-2 whitespace-nowrap">{x.at}</td><td className="p-2">{x.label}</td><td className="num p-2 text-right">{brl(x.base)}</td><td className="num p-2 text-right font-bold">{brl(x.amount)}</td><td className="p-2">{ST[x.status] ?? x.status}</td></tr>)}</tbody></table></div>}
      </>}
    </section>
  );
}
