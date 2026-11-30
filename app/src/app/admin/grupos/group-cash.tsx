"use client";
import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { brl } from "@/lib/park";
import { COUNTER, METHOD, type CounterMethod } from "@/lib/pay-labels";
import type { Account } from "@/lib/group-pay";

const hm = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const toCents = (s: string) => Math.round(Number(s.trim().replace(/\./g, "").replace(",", ".")) * 100) || 0;
const money = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const STATE = { PENDING: "Link em aberto", PAID: "Pago", CANCELLED: "Cancelado", REVERSED: "Estornado" } as Record<string, string>;

/** Conta do grupo: saldo, receber no balcão ou gerar link para uma parte, escolhendo quem está sendo pago. */
export default function GroupCash({ groupId, focusId, isAdmin, onChange }: { groupId: string; focusId?: string | null; isAdmin: boolean; onChange?: () => void }) {
  const [a, setA] = useState<(Account & { sellers: { id: string; name: string }[] }) | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [f, setF] = useState({ payer: "", amount: "", method: "DINHEIRO" as CounterMethod | "LINK", cpf: "", billing: "PIX" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await fetch(`/api/admin/groups/pay?id=${groupId}`); if (r.ok) setA(await r.json()); }, [groupId]);
  useEffect(() => { setA(null); setSel({}); setMsg(null); setF((x) => ({ ...x, payer: "", amount: "", cpf: "" })); void load(); }, [load]);

  async function send(body: object, okText: string) {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/admin/groups/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) { setMsg({ ok: false, t: d.error || "Não foi possível" }); void load(); return false; }
    setMsg({ ok: true, t: okText, url: d.url }); setSel({}); setF((x) => ({ ...x, payer: "", amount: "", cpf: "" })); await load(); onChange?.(); return true;
  }
  if (!a) return <div className="a-card p-5"><div className="a-skel h-24" /></div>;

  const ids = a.members.filter((m) => sel[m.id]).map((m) => m.id);
  // ao marcar pessoas, sugere a soma delas (o valor continua editável)
  const pick = (id: string, on: boolean) => {
    const next = { ...sel, [id]: on }; setSel(next);
    const s = a.members.filter((m) => next[m.id]).reduce((t, m) => t + m.seatCents, 0);
    setF((x) => ({ ...x, amount: s ? money(Math.min(s, a.availableCents)) : "", payer: x.payer || (on ? a.members.find((m) => m.id === id)?.name ?? "" : x.payer) }));
  };
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = toCents(f.amount);
    if (!cents) return setMsg({ ok: false, t: "Informe o valor." });
    if (f.method === "LINK") return void send({ action: "link", groupId, cents, payerName: f.payer, cpfCnpj: f.cpf, billing: f.billing, memberIds: ids }, "Link gerado. Envie para quem vai pagar; a baixa é automática.");
    if (window.confirm(`Você RECEBEU ${brl(cents)} (${METHOD[f.method]}) de ${f.payer}?${f.method !== "DINHEIRO" ? " Confira o comprovante antes de confirmar." : ""}`)) void send({ action: "counter", groupId, cents, method: f.method, payerName: f.payer, memberIds: ids }, `Recebimento de ${brl(cents)} registrado.`);
  }
  const open = a.status === "OPEN" || a.status === "INVOICED";
  const shown = a.payments.filter((p) => p.status !== "CANCELLED");

  return (
    <section className="a-card grid gap-4 p-4 sm:p-5" aria-label={`Pagamento do grupo ${a.name}`}>
      <div><h3 className="a-title">Pagamento do grupo {a.name}</h3>{a.status === "CLOSED" && <p className="mt-1 text-[13px] font-semibold" style={{ color: "var(--warn)" }}>Encerrado com pagamento parcial: {a.closedNote}</p>}</div>
      <label className="flex flex-wrap items-center gap-2 text-[13px]">Vendedor
        <select className="a-input w-56" aria-label="Vendedor do grupo" disabled={busy || a.status === "CANCELLED" || (!isAdmin && !!a.sellerId)} value={a.sellerId ?? ""} onChange={(e) => { const name = a.sellers.find((s) => s.id === e.target.value)?.name; if (window.confirm(e.target.value ? `Definir ${name} como vendedor do grupo ${a.name}? A comissão ainda não paga vai para ele.${isAdmin ? "" : " Depois, só o administrador muda."}` : "Deixar o grupo sem vendedor? A comissão ainda não paga é cancelada.")) void send({ action: "seller", groupId, sellerId: e.target.value || null }, "Vendedor atualizado."); }}>
          <option value="" disabled={!isAdmin}>Sem vendedor</option>{a.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}{a.sellerId && !a.sellers.some((s) => s.id === a.sellerId) && <option value={a.sellerId}>Vendedor inativo</option>}
        </select></label>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Total", a.totalCents, undefined], ["Recebido", a.paidCents, "var(--ok)"], ["Falta", a.balanceCents, a.balanceCents ? "var(--warn)" : "var(--ok)"]].map(([l, v, c]) => <div key={l as string} className="a-card-flat px-2 py-2.5"><div className="a-faint text-[11px] font-semibold">{l}</div><div className="num text-[17px] font-extrabold leading-tight" style={{ color: c as string | undefined }}>{brl(v as number)}</div></div>)}
      </div>
      {a.corkageCents > 0 && <p className="a-faint text-xs">O total inclui {brl(a.corkageCents)} de taxa de rolha.</p>}
      {msg && <div role="status" className="a-card-flat grid gap-2 px-3 py-2.5 text-[13px] font-semibold" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}{msg.url && <span className="flex flex-wrap gap-2"><a className="a-btn a-btn-sm" href={msg.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Abrir</a><button type="button" className="a-btn a-btn-sm" onClick={() => navigator.clipboard?.writeText(msg.url!)}><Copy size={13} /> Copiar link</button></span>}</div>}

      {open && a.balanceCents > 0 && (
        <form onSubmit={submit} className="grid gap-3">
          {a.members.length > 0 && (
            <fieldset>
              <legend className="a-label">Quem está sendo pago (opcional)</legend>
              <ul className="scroll-thin grid max-h-64 gap-1 overflow-y-auto">
                {a.members.map((m) => (
                  <li key={m.id}><label className="a-card-flat flex items-center gap-2.5 px-3 py-2" style={{ borderColor: sel[m.id] || m.id === focusId ? "var(--brand-hi)" : undefined, cursor: m.state === "open" ? "pointer" : "default" }}>
                    <input type="checkbox" className="h-5 w-5 accent-[#2f7df0]" checked={m.state !== "open" || !!sel[m.id]} disabled={m.state !== "open"} onChange={(e) => pick(m.id, e.target.checked)} />
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{m.name}{m.kind === "CHILD" ? <span className="a-faint font-normal"> · criança</span> : null}</span>
                    <span className="a-chip" style={{ color: m.state === "paid" ? "var(--ok)" : m.state === "pending" ? "var(--warn)" : undefined }}>{m.state === "paid" ? "Pago" : m.state === "pending" ? "Link enviado" : brl(m.seatCents)}</span>
                  </label></li>
                ))}
              </ul>
            </fieldset>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs">Quem está pagando<input className="a-input mt-1 w-full" required minLength={2} value={f.payer} onChange={(e) => setF({ ...f, payer: e.target.value })} /></label>
            <label className="text-xs">Valor (R$) · falta {brl(a.availableCents)}<input className="a-input mt-1 w-full" required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={money(a.availableCents)} /></label>
            <label className="text-xs">Forma<select className="a-input mt-1 w-full" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as CounterMethod | "LINK" })}>{COUNTER.map((m) => <option key={m} value={m}>{METHOD[m]}</option>)}<option value="LINK">Gerar link (Asaas)</option></select></label>
          </div>
          {f.method === "LINK" && <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs">CPF/CNPJ de quem paga<input className="a-input mt-1 w-full" required inputMode="numeric" value={f.cpf} onChange={(e) => setF({ ...f, cpf: e.target.value })} /></label><label className="text-xs">Pagamento do link<select className="a-input mt-1 w-full" value={f.billing} onChange={(e) => setF({ ...f, billing: e.target.value })}><option value="PIX">PIX</option><option value="BOLETO">Boleto</option><option value="CREDIT_CARD">Cartão (soma a taxa)</option></select></label></div>}
          <button disabled={busy} className="a-btn a-btn-primary h-12 justify-center text-[15px]">{busy ? "Aguarde…" : f.method === "LINK" ? "Gerar link" : `Registrar recebimento${toCents(f.amount) ? ` de ${brl(toCents(f.amount))}` : ""}`}</button>
        </form>
      )}

      {shown.length > 0 && (
        <ul className="grid gap-1.5" aria-label="Lançamentos">
          {shown.map((p) => (
            <li key={p.id} className="a-card-flat flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1"><b>{p.payer}</b> · {brl(p.cents)} · {p.methodLabel}{p.full ? " (saldo inteiro)" : ""}<span className="a-faint block text-xs">{STATE[p.status] ?? p.status} · {hm(p.at)} · lançado por {p.by}{p.people.length ? ` · paga: ${p.people.join(", ")}` : ""}</span></span>
              {p.url && <a className="a-btn a-btn-sm" href={p.url} target="_blank" rel="noreferrer">Abrir link</a>}
              {p.status === "PENDING" && <button className="a-btn a-btn-sm" disabled={busy} onClick={() => window.confirm("Cancelar este link?") && send({ action: "cancelLink", paymentId: p.id }, "Link cancelado.")}>Cancelar</button>}
              {isAdmin && p.status === "PAID" && p.method !== "LINK" && <button className="a-btn a-btn-sm" disabled={busy} onClick={() => window.confirm(`Estornar ${brl(p.cents)} lançado por ${p.by}? Use para corrigir lançamento errado ou devolução.`) && send({ action: "reverse", paymentId: p.id }, "Lançamento estornado.")}>Estornar</button>}
            </li>
          ))}
        </ul>
      )}
      {isAdmin && open && a.paidCents > 0 && a.balanceCents > 0 && <button className="a-btn justify-self-start" disabled={busy} onClick={() => { const reason = window.prompt(`Encerrar o grupo com ${brl(a.paidCents)} recebidos, abrindo mão de ${brl(a.balanceCents)}. A comissão será sobre o que entrou. Qual o motivo?`); if (reason) void send({ action: "close", groupId, reason }, "Grupo encerrado com o valor recebido."); }}>Encerrar com o valor recebido</button>}
      {isAdmin && a.status === "CLOSED" && <button className="a-btn justify-self-start" disabled={busy} onClick={() => send({ action: "reopen", groupId }, "Grupo reaberto.")}>Reabrir grupo</button>}
    </section>
  );
}
