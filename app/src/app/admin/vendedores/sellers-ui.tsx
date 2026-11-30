"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Pencil, Plus, Send } from "lucide-react";
import { brl } from "@/lib/park";
import { Chip } from "../ui";
import { PayOutside, UndoOutside } from "./outside";

export type SellerRow = { id: string; name: string; code: string; link: string; sale: string; access: string; phone: string; email: string; pixKey: string; pixKeyType: string; active: boolean; canReceive: boolean; titleMode: string; titleValue: number; dailyMode: string; dailyValue: number; notes: string; clients: number; pending: number; paying: number; paid: number };
export type PayoutRow = { manual: boolean; id: string; seller: string; amount: number; status: string; at: string; error: string };

const label = (mode: string, v: number) => (mode === "FIXED" ? brl(v) : `${(v / 100).toLocaleString("pt-BR")}%`);
const toInput = (mode: string, v: number) => (mode === "FIXED" ? (v / 100).toFixed(2).replace(".", ",") : String(v / 100).replace(".", ","));
const fromInput = (mode: string, s: string) => Math.round((Number(s.replace(/\./g, "").replace(",", ".")) || 0) * 100) * (mode === "FIXED" ? 1 : 1);
const PAY_ST: Record<string, [string, "ok" | "warn" | "bad" | undefined]> = { PROCESSING: ["Processando", "warn"], SENT: ["Pago", "ok"], AWAITING: ["Aguardando o Asaas (ainda não pago)", "warn"], FAILED: ["Falhou", "bad"], UNKNOWN: ["Sem resposta: conferir no Asaas", "bad"] };

async function api(url: string, body: object) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json().catch(() => ({}))) } as { ok: boolean; error?: string; messages?: string[]; name?: string; users?: number; leads?: number };
}

type Draft = { id?: string; name: string; phone: string; email: string; pixKey: string; pixKeyType: string; active: boolean; canReceive: boolean; tMode: string; tVal: string; dMode: string; dVal: string; notes: string };
const blank: Draft = { name: "", phone: "", email: "", pixKey: "", pixKeyType: "CPF", active: true, canReceive: false, tMode: "PERCENT", tVal: "10", dMode: "PERCENT", dVal: "10", notes: "" };

function Rule({ title, mode, val, onMode, onVal }: { title: string; mode: string; val: string; onMode: (v: string) => void; onVal: (v: string) => void }) {
  return (
    <div><label className="a-h mb-1 block">{title}</label>
      <div className="flex gap-2"><select className="a-input w-32" value={mode} onChange={(e) => onMode(e.target.value)}><option value="PERCENT">Percentual %</option><option value="FIXED">Valor fixo R$</option></select>
        <input className="a-input min-w-0 flex-1" inputMode="decimal" value={val} onChange={(e) => onVal(e.target.value)} aria-label={`${title}: valor`} /></div></div>
  );
}

export function Sellers({ sellers, payouts, enabled, hour }: { sellers: SellerRow[]; payouts: PayoutRow[]; enabled: boolean; hour: number }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState({ enabled, hour });
  const [lk, setLk] = useState({ q: "", sellerId: "" });
  const flash = (ok: boolean, t: string) => setMsg({ ok, t });

  const edit = (s: SellerRow) => setDraft({ id: s.id, name: s.name, phone: s.phone, email: s.email, pixKey: s.pixKey, pixKeyType: s.pixKeyType || "CPF", active: s.active, canReceive: s.canReceive, tMode: s.titleMode, tVal: toInput(s.titleMode, s.titleValue), dMode: s.dailyMode, dVal: toInput(s.dailyMode, s.dailyValue), notes: s.notes });
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!draft) return; setBusy(true);
    const r = await api("/api/admin/sellers", { id: draft.id, name: draft.name, phone: draft.phone, email: draft.email, pixKey: draft.pixKey, pixKeyType: draft.pixKey ? draft.pixKeyType : "", active: draft.active, canReceive: draft.canReceive, title: { mode: draft.tMode, value: fromInput(draft.tMode, draft.tVal) }, daily: { mode: draft.dMode, value: fromInput(draft.dMode, draft.dVal) }, notes: draft.notes });
    setBusy(false);
    if (!r.ok) return flash(false, r.error || "Erro ao salvar");
    setDraft(null); flash(true, "Vendedor salvo."); router.refresh();
  }
  async function saveAuto() {
    setBusy(true); const r = await api("/api/admin/sellers", { settings: auto }); setBusy(false);
    flash(r.ok, r.ok ? (auto.enabled ? `Repasse automático ligado: todo dia às ${auto.hour}h.` : "Repasse automático desligado.") : r.error || "Erro"); router.refresh();
  }
  async function pay(sellerId?: string, name?: string, amount?: number) {
    const what = sellerId ? `${brl(amount ?? 0)} para ${name}` : "tudo que está a pagar, para todos os vendedores";
    if (!window.confirm(`Enviar agora por PIX (Asaas): ${what}? Isso movimenta dinheiro de verdade.`)) return;
    setBusy(true); const r = await api("/api/admin/sellers/payout", { action: "pay", sellerId }); setBusy(false);
    flash(r.ok, (r.messages ?? [r.error ?? "Erro"]).join(" · ") || "Nada a pagar."); router.refresh();
  }
  async function renew(s: SellerRow) {
    if (!window.confirm(`Trocar o link de acesso de ${s.name}? O link atual para de funcionar.`)) return;
    const r = await api("/api/admin/sellers/access", { id: s.id }); flash(r.ok, r.ok ? "Link trocado. Copie o novo em “Link logado”." : r.error || "Erro"); router.refresh();
  }
  async function resolve(id: string, sent: boolean) {
    if (!window.confirm(sent ? "Confirma que o PIX foi enviado (conferido no Asaas)?" : "Confirma que o PIX NÃO foi enviado? As comissões voltam para 'a pagar'.")) return;
    await api("/api/admin/sellers/payout", { action: "resolve", payoutId: id, sent }); router.refresh();
  }
  async function link(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); const r = await api("/api/admin/sellers/link", { q: lk.q, sellerId: lk.sellerId || null }); setBusy(false);
    flash(r.ok, r.ok ? `${r.name}: ${lk.sellerId ? "vinculado ao vendedor" : "vínculo removido"} (${r.users} cadastro(s), ${r.leads} lead(s)).` : r.error || "Erro"); if (r.ok) router.refresh();
  }
  const set = (k: keyof Draft, v: string | boolean) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <div className="mt-6 grid gap-6">
      {msg && <div role="status" className="a-card px-4 py-3 text-[13px]" style={{ color: msg.ok ? "var(--ok)" : "var(--bad)" }}>{msg.t}</div>}

      <div className="a-card flex flex-wrap items-end gap-4 p-5">
        <div className="min-w-48 flex-1"><div className="a-title">Repasse diário por PIX</div><p className="a-muted mt-1 text-[12.5px]">No fim do dia, o sistema soma o que cada vendedor tem a receber e envia um PIX pela API do Asaas para a chave cadastrada. Vendedor sem chave PIX fica acumulando. A conta do Asaas precisa ter saldo e permitir transferências via API.</p></div>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={auto.enabled} onChange={(e) => setAuto({ ...auto, enabled: e.target.checked })} /> Ligado</label>
        <label className="text-[13px]">Depois das <input className="a-input ml-1 inline-block w-16" type="number" min={0} max={23} value={auto.hour} onChange={(e) => setAuto({ ...auto, hour: Number(e.target.value) })} /> h</label>
        <button className="a-btn" disabled={busy} onClick={saveAuto}>Salvar</button>
        <button className="a-btn" disabled={busy} onClick={() => pay()}><Send size={14} /> Pagar tudo agora</button>
      </div>

      <div className="flex items-center justify-between"><h2 className="a-h">Vendedores</h2><button className="a-btn" onClick={() => setDraft({ ...blank })}><Plus size={14} /> Novo vendedor</button></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {sellers.length === 0 && <div className="a-card a-muted p-6 text-[13px]">Nenhum vendedor ainda. Cadastre o primeiro e copie o link de afiliado dele.</div>}
        {sellers.map((s) => (
          <div key={s.id} className="a-card p-5" style={s.active ? undefined : { opacity: 0.65 }}>
            <div className="flex items-start justify-between gap-3"><div><div className="a-title">{s.name} {!s.active && <Chip>Inativo</Chip>}</div><div className="a-faint text-xs">{s.clients} cliente(s) vinculado(s){s.pixKey ? ` · PIX ${s.pixKeyType}` : " · sem chave PIX"}{s.canReceive ? " · pode dar baixa em pagamento" : ""}</div></div>
              <button className="a-btn a-btn-sm" onClick={() => edit(s)}><Pencil size={13} /> Editar</button></div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[13px]"><div><div className="a-faint text-xs">Título (sobre o total, na entrada)</div><b>{label(s.titleMode, s.titleValue)}</b></div><div><div className="a-faint text-xs">Diária</div><b>{label(s.dailyMode, s.dailyValue)}</b></div></div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-[13px]"><div><div className="a-faint text-xs">A pagar</div><b className="num">{brl(s.pending)}</b></div><div><div className="a-faint text-xs">Em repasse</div><b className="num">{brl(s.paying)}</b></div><div><div className="a-faint text-xs">Já pago</div><b className="num">{brl(s.paid)}</b></div></div>
            <div className="mt-4 grid gap-2">
              <div className="flex items-center gap-2"><span className="a-faint w-20 shrink-0 text-xs">Venda</span><input readOnly value={s.sale} className="a-input min-w-0 flex-1 text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Link de venda (cliente se cadastra sozinho)" />
                <button className="a-btn a-btn-sm" onClick={() => { navigator.clipboard?.writeText(s.sale); flash(true, "Link de venda copiado: o cliente se cadastra e contrata sozinho."); }}><Copy size={13} /> Copiar</button></div>
              <div className="flex items-center gap-2"><span className="a-faint w-20 shrink-0 text-xs">Site</span><input readOnly value={s.link} className="a-input min-w-0 flex-1 text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Link do site com indicação" />
                <button className="a-btn a-btn-sm" onClick={() => { navigator.clipboard?.writeText(s.link); flash(true, "Link do site copiado."); }}><Copy size={13} /> Copiar</button></div></div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button className="a-btn a-btn-sm" title="Link com o painel pessoal do vendedor (sem senha)" onClick={() => { navigator.clipboard?.writeText(s.access); flash(true, `Link de acesso de ${s.name} copiado. Quem tem o link vê o saldo e as comissões dele.`); }}><Copy size={13} /> Painel do vendedor</button>
              <button className="a-btn a-btn-sm" title="Invalida o link de acesso atual e gera outro" onClick={() => renew(s)}>Trocar</button>
              <button className="a-btn a-btn-sm" disabled={busy || s.pending < 1 || !s.pixKey} onClick={() => pay(s.id, s.name, s.pending)}><Send size={13} /> Pagar {s.pending > 0 ? brl(s.pending) : ""}</button>
              <PayOutside sellerId={s.id} name={s.name} disabled={s.pending < 1} /></div>
          </div>))}
      </div>

      <form onSubmit={link} className="a-card flex flex-wrap items-end gap-3 p-5">
        <div className="min-w-48 flex-1"><div className="a-title">Vincular cliente a um vendedor</div><p className="a-muted mt-1 text-[12.5px]">Pelo telefone ou e-mail do cliente (lead ou sócio). Quem entra pelo link de afiliado já é vinculado sozinho. Vale para títulos, renovações e diárias futuras.</p></div>
        <input className="a-input w-56" placeholder="Telefone ou e-mail do cliente" value={lk.q} onChange={(e) => setLk({ ...lk, q: e.target.value })} required />
        <select className="a-input w-48" value={lk.sellerId} onChange={(e) => setLk({ ...lk, sellerId: e.target.value })}><option value="">— remover vínculo —</option>{sellers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <button className="a-btn" disabled={busy}>Aplicar</button>
      </form>

      <div><h2 className="a-h mb-3">Repasses enviados</h2>
        <div className="a-card overflow-x-auto">{payouts.length === 0 ? <p className="a-muted p-5 text-[13px]">Nenhum repasse ainda.</p> : (
          <table className="w-full text-[13px]"><tbody>{payouts.map((p) => (
            <tr key={p.id} className="border-t first:border-t-0" style={{ borderColor: "var(--line)" }}><td className="p-3 whitespace-nowrap">{p.at}</td><td className="p-3">{p.seller}</td><td className="num p-3 font-bold">{brl(p.amount)}</td>
              <td className="p-3"><Chip tone={p.manual && p.status === "FAILED" ? undefined : PAY_ST[p.status]?.[1]} title={p.error}>{p.manual && p.status === "FAILED" ? "Desfeito" : PAY_ST[p.status]?.[0] ?? p.status}</Chip>{p.error && (p.status !== "SENT" || p.error.startsWith("Pago por fora")) && <span className="a-faint ml-2 text-xs">{p.error.slice(0, 90)}</span>}</td>
              <td className="p-3 text-right">{p.manual && p.status === "SENT" && <UndoOutside payoutId={p.id} />}{p.status === "UNKNOWN" && <><button className="a-btn a-btn-sm" onClick={() => resolve(p.id, true)}>Foi enviado</button> <button className="a-btn a-btn-sm" onClick={() => resolve(p.id, false)}>Não foi enviado</button></>}</td></tr>))}</tbody></table>)}</div></div>

      {draft && (
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/60 p-4" onClick={() => setDraft(null)}>
          <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="a-card my-8 grid w-full max-w-xl gap-4 p-6">
            <div className="a-title text-lg">{draft.id ? "Editar vendedor" : "Novo vendedor"}</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="a-h mb-1 block">Nome</label><input className="a-input" value={draft.name} onChange={(e) => set("name", e.target.value)} required /></div>
              <div><label className="a-h mb-1 block">WhatsApp</label><input className="a-input" value={draft.phone} onChange={(e) => set("phone", e.target.value)} /></div>
              <div><label className="a-h mb-1 block">E-mail</label><input className="a-input" type="email" value={draft.email} onChange={(e) => set("email", e.target.value)} /></div>
              <Rule title="Comissão sobre título" mode={draft.tMode} val={draft.tVal} onMode={(v) => set("tMode", v)} onVal={(v) => set("tVal", v)} />
              <Rule title="Comissão sobre diária" mode={draft.dMode} val={draft.dVal} onMode={(v) => set("dMode", v)} onVal={(v) => set("dVal", v)} />
              <div><label className="a-h mb-1 block">Tipo da chave PIX</label><select className="a-input" value={draft.pixKeyType} onChange={(e) => set("pixKeyType", e.target.value)}><option value="CPF">CPF</option><option value="CNPJ">CNPJ</option><option value="EMAIL">E-mail</option><option value="PHONE">Celular</option><option value="EVP">Chave aleatória</option></select></div>
              <div><label className="a-h mb-1 block">Chave PIX</label><input className="a-input" value={draft.pixKey} onChange={(e) => set("pixKey", e.target.value)} /></div>
              <div className="sm:col-span-2"><label className="a-h mb-1 block">Observações</label><input className="a-input" value={draft.notes} onChange={(e) => set("notes", e.target.value)} /></div>
            </div>
            <p className="a-muted text-[12.5px]">Título: a comissão é calculada sobre o valor <b>total</b> do título e vai toda para o saldo quando a <b>entrada</b> é confirmada; renovações pagas comissionam sobre o valor da renovação. Diária: calculada sobre o total registrado na portaria. Valor fixo vale por venda.</p>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={draft.active} onChange={(e) => set("active", e.target.checked)} /> Ativo (o link para de vincular novos clientes quando inativo)</label>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={draft.canReceive} onChange={(e) => set("canReceive", e.target.checked)} /><span><b>Pode dar baixa em pagamento de grupo</b><span className="a-faint block text-xs">Ligado: ele registra pela Pérola que recebeu dinheiro, maquininha ou PIX direto, e isso pode liberar a comissão dele. Desligado: ele só gera links, com baixa automática pelo Asaas.</span></span></label>
            <div className="flex justify-end gap-2"><button type="button" className="a-btn" onClick={() => setDraft(null)}>Cancelar</button><button className="a-btn a-btn-primary" disabled={busy}>Salvar</button></div>
          </form>
        </div>)}
    </div>
  );
}
