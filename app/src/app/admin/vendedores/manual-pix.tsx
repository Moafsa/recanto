"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { brl } from "@/lib/park";
import { Chip } from "../ui";

export type ManualPixRow = { id: string; amount: number; key: string; type: string; note: string; status: string; at: string; by: string; error: string };
const ST: Record<string, [string, "ok" | "warn" | "bad" | undefined]> = { PROCESSING: ["Processando", "warn"], AWAITING: ["Aguardando o Asaas (ainda não pago)", "warn"], SENT: ["Pago", "ok"], FAILED: ["Falhou", "bad"], UNKNOWN: ["Sem resposta: conferir no Asaas", "bad"] };
const TYPES: [string, string][] = [["EMAIL", "E-mail"], ["CPF", "CPF"], ["CNPJ", "CNPJ"], ["PHONE", "Celular"], ["EVP", "Chave aleatória"]];
const guess = (s: string) => { const t = s.trim(), d = t.replace(/\D/g, ""); return t.includes("@") ? "EMAIL" : /^[0-9a-f]{8}-/i.test(t) ? "EVP" : d.length === 14 ? "CNPJ" : t.startsWith("+") || d.length === 10 ? "PHONE" : "CPF"; };
const cents = (s: string) => Math.round((Number(s.replace(/\./g, "").replace(",", ".")) || 0) * 100);

export function ManualPix({ rows, max }: { rows: ManualPixRow[]; max: number }) {
  const router = useRouter();
  const [f, setF] = useState({ key: "", type: "EMAIL", value: "", note: "" });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const post = async (body: object) => { const r = await fetch("/api/admin/sellers/pix", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; message?: string; error?: string }; };
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const amount = cents(f.value);
    if (amount < 100) return setMsg({ ok: false, t: "Informe o valor (mínimo R$ 1,00)." });
    const label = TYPES.find(([k]) => k === f.type)?.[1];
    if (!window.confirm(`Enviar agora ${brl(amount)} por PIX para a chave (${label}):\n\n${f.key.trim()}\n\nIsso movimenta dinheiro de verdade e não dá para desfazer pelo sistema.`)) return;
    setBusy(true); const r = await post({ action: "send", amountCents: amount, pixKey: f.key, pixKeyType: f.type, note: f.note });
    setBusy(false); setMsg({ ok: r.ok, t: r.message || r.error || "Erro" });
    if (r.ok) setF({ key: "", type: "EMAIL", value: "", note: "" });
    router.refresh();
  }
  async function resolve(id: string, sent: boolean) {
    if (!window.confirm(sent ? "Confirma que o PIX foi enviado (conferido no Asaas)?" : "Confirma que o PIX NÃO foi enviado?")) return;
    await post({ action: "resolve", id, sent }); router.refresh();
  }
  return (
    <div className="grid gap-3">
      <form onSubmit={send} className="a-card grid gap-3 p-5">
        <div><div className="a-title">Enviar PIX para qualquer chave</div><p className="a-muted mt-1 text-[12.5px]">Informe a chave e o valor: o sistema envia pela API do Asaas, com a conta da plataforma. Limite de {brl(max)} por envio. Fica registrado quem enviou.</p></div>
        {msg && <div role="status" className="text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</div>}
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem_8rem]">
          <div><label className="a-h mb-1 block">Chave PIX</label><input className="a-input" value={f.key} required placeholder="e-mail, CPF, CNPJ, celular ou chave aleatória" onChange={(e) => { const v = e.target.value; setF({ ...f, key: v, type: touched ? f.type : guess(v) }); }} /></div>
          <div><label className="a-h mb-1 block">Tipo</label><select className="a-input" value={f.type} onChange={(e) => { setTouched(true); setF({ ...f, type: e.target.value }); }}>{TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="a-h mb-1 block">Valor (R$)</label><input className="a-input" inputMode="decimal" required placeholder="0,00" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
        </div>
        <div className="flex flex-wrap items-end gap-3"><div className="min-w-48 flex-1"><label className="a-h mb-1 block">Descrição (opcional)</label><input className="a-input" maxLength={100} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
          <button className="a-btn a-btn-primary" disabled={busy}><Send size={14} /> Enviar PIX</button></div>
      </form>
      {rows.length > 0 && <div className="a-card overflow-x-auto"><table className="w-full text-[13px]"><tbody>{rows.map((p) => (
        <tr key={p.id} className="border-t first:border-t-0" style={{ borderColor: "var(--line)" }}><td className="p-3 whitespace-nowrap">{p.at}</td><td className="p-3">{p.key}<div className="a-faint text-xs">{p.note || p.type} · por {p.by}</div></td><td className="num p-3 font-bold">{brl(p.amount)}</td>
          <td className="p-3"><Chip tone={ST[p.status]?.[1]} title={p.error}>{ST[p.status]?.[0] ?? p.status}</Chip>{p.error && p.status !== "SENT" && <div className="a-faint mt-1 text-xs">{p.error}</div>}</td>
          <td className="p-3 text-right">{p.status === "UNKNOWN" && <><button className="a-btn a-btn-sm" onClick={() => resolve(p.id, true)}>Foi enviado</button> <button className="a-btn a-btn-sm" onClick={() => resolve(p.id, false)}>Não foi</button></>}</td></tr>))}</tbody></table></div>}
    </div>
  );
}
